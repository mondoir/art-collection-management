package main

import (
	"errors"
	"fmt"
	"os"
	"strings"
)

func (t *transaction) checkVolumes() error {
	for _, v := range []struct{ id, path, suffix string }{{t.App, "/app/data", "_app_data"}, {t.DB, "/var/lib/postgresql/data", "_pgdata"}} {
		expected := t.Source.Project + v.suffix
		mount, err := inspect(v.id, fmt.Sprintf(`{{range .Mounts}}{{if eq .Destination %q}}{{.Type}}:{{.Name}}:{{.RW}}{{end}}{{end}}`, v.path))
		if err != nil || mount != "volume:"+expected+":true" {
			return errors.New("unsupported persistence layout")
		}
		users, err := query("ps", "-q", "--no-trunc", "--filter", "volume="+expected)
		if err != nil || users != v.id {
			return errors.New("unexpected volume consumer")
		}
	}
	t.Volume = t.Source.Project + "_app_data"
	return nil
}
func stopped(id string) error {
	state, err := inspect(id, "{{.State.Status}}")
	if err != nil || state != "exited" {
		return errors.New("expected stopped source")
	}
	return nil
}
func (t *transaction) capture() error {
	s := t.Source
	if err := probe(s.Project, t.App, t.DB, s.Version, t.Image, s.Port); err != nil {
		return err
	}
	if err := t.checkVolumes(); err != nil {
		return err
	}
	// Older Node PID 1 builds can ignore SIGTERM. Require operator-drained
	// ingress and verify the service is idle before asking Docker to stop it.
	if err := waitFor(func() error { return action("exec", t.App, "node", "-e", idleCheck) }); err != nil {
		return errors.New("active service connections; drain ingress first")
	}
	if err := t.checkpoint("capturing"); err != nil {
		return err
	}
	if err := t.maintenance(t.DB, true); err != nil {
		return err
	}
	if err := action("stop", t.App); err != nil {
		return err
	}
	if err := stopped(t.App); err != nil {
		return err
	}
	n, err := sql(t.DB, "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND pid<>pg_backend_pid()")
	if err != nil || n != "0" {
		return errors.New("database still has clients")
	}
	// Keep the partially captured file as evidence; only promote after fsync.
	file := t.Directory + "/database.partial"
	f, err := os.OpenFile(file, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	err = stream(nil, f, "exec", t.DB, "pg_dump", "-Fc", "-U", dbUser, database)
	err = errors.Join(err, f.Sync(), f.Close())
	if err != nil {
		return err
	}
	if err = action("stop", "--time", "60", t.DB); err != nil {
		return err
	}
	if err = stopped(t.DB); err != nil {
		return err
	}
	if err = os.Rename(file, t.Directory+"/database.dump"); err != nil {
		return err
	}
	if err = flush(t.Directory); err != nil {
		return err
	}
	return t.save(captured)
}
func ready(db string) error {
	return waitFor(func() error {
		// A new Postgres image starts a temporary socket-only server during init.
		if err := action("exec", db, "pg_isready", "-h", "127.0.0.1", "-U", dbUser, "-d", database); err != nil {
			return err
		}
		v, err := sql(db, "SELECT 1")
		if err != nil || v != "1" {
			return errors.New("database not ready")
		}
		return nil
	})
}
func (t *transaction) trial(private string) error {
	if err := t.checkpoint("checking-space"); err != nil {
		return err
	}
	space, err := t.capacity(private)
	if err != nil {
		return err
	}
	if err = space.ensure(); err != nil {
		return err
	}
	if err = t.checkpoint("draining"); err != nil {
		return err
	}
	if err := t.capture(); err != nil {
		return err
	}
	if err := t.checkpoint("restoring-database"); err != nil {
		return err
	}
	if err := t.compose(false, "up", "-d", "--no-build", dbService); err != nil {
		return err
	}
	db, err := service(t.Target, dbService)
	if err != nil {
		return err
	}
	if err = ready(db); err != nil {
		return err
	}
	image, err := inspect(db, "{{.Image}}")
	if err != nil || image != t.CandidateDBImage {
		return errors.New("database image changed")
	}
	if err = t.confirmLimit(dbService, db); err != nil {
		return err
	}
	f, err := os.Open(t.Directory + "/database.dump")
	if err != nil {
		return err
	}
	defer f.Close()
	if err = stream(f, nil, "exec", "-i", db, "pg_restore", "--single-transaction", "--exit-on-error", "-U", dbUser, "-d", database); err != nil {
		return err
	}
	if err = t.maintenance(db, false); err != nil {
		return err
	}
	if err = t.compose(false, "create", "--no-build", appService); err != nil {
		return err
	}
	if err = t.checkpoint("copying-files"); err != nil {
		return err
	}
	if err = action("run", "--rm", "--memory", "192m", "--name", t.Target+"-copy", "--network", "none", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "1001:1001", "-v", t.Volume+":/source:ro", "-v", t.Target+"_app_data:/app/data", "--entrypoint", "node", t.NewImage, "--input-type=module", "-e", copyProgram); err != nil {
		return err
	}
	if err = t.checkpoint("verifying"); err != nil {
		return err
	}
	if err = t.compose(false, "start", appService); err != nil {
		return err
	}
	app, err := service(t.Target, appService)
	if err != nil {
		return err
	}
	if err = waitFor(func() error { return probe(t.Target, app, db, t.Version, t.NewImage, 0) }); err != nil {
		return err
	}
	t.TrialDB = db
	if err = t.checkCandidate(app, db); err != nil {
		return err
	}
	return t.checkpoint("verified")
}
func (t *transaction) rollback() error {
	// No restore into the live database. Leave failed trial volumes and dump intact.
	if err := t.compose(false, "stop"); err != nil {
		return err
	}
	if err := checkPortOwner(t.Source.Port, t.App); err != nil {
		return err
	}
	if err := binding(t.App, t.Source.Port); err != nil {
		return err
	}
	for _, kind := range []string{dbService, appService} {
		id, err := service(t.Source.Project, kind)
		if err != nil {
			return err
		}
		if kind == dbService && id != t.DB || kind == appService && id != t.App {
			return errors.New("source identity changed; refusing restart")
		}
		if kind == dbService {
			if image, e := inspect(id, "{{.Image}}"); e != nil || image != t.DatabaseImage {
				return errors.New("source database image changed")
			}
		}
		if err = action("start", id); err != nil {
			return err
		}
		if kind == dbService {
			if err = ready(id); err != nil {
				return err
			}
			if err = t.maintenance(id, false); err != nil {
				return err
			}
		}
	}
	return waitFor(func() error {
		if err := probe(t.Source.Project, t.App, t.DB, t.Source.Version, t.Image, t.Source.Port); err != nil {
			return err
		}
		return t.checkVolumes()
	})
}
func (t *transaction) activate() error {
	if err := stopped(t.App); err != nil {
		return err
	}
	if err := stopped(t.DB); err != nil {
		return err
	}
	db, err := service(t.Target, dbService)
	if err != nil {
		return err
	}
	if db != t.TrialDB {
		return errors.New("candidate database identity changed")
	}
	if err = action("start", db); err != nil {
		return err
	}
	if err = ready(db); err != nil {
		return err
	}
	image, err := query("image", "inspect", "-f", "{{.Id}}", t.Target+"-app:local")
	if err != nil || image != t.NewImage {
		return errors.New("candidate image tag changed")
	}
	volume, err := query("volume", "inspect", "-f", "{{.CreatedAt}}", t.Target+"_app_data")
	if err != nil || volume != t.MediaCreated || volume == "" {
		return errors.New("verified media volume missing or replaced")
	}
	existing, err := service(t.Target, appService)
	if err != nil {
		return err
	}
	if err = checkPortOwner(t.Source.Port, existing); err != nil {
		return err
	}
	if err = t.compose(true, "up", "-d", "--no-build", "--no-deps", appService); err != nil {
		return err
	}
	app, err := service(t.Target, appService)
	if err != nil {
		return err
	}
	return waitFor(func() error {
		if err := probe(t.Target, app, db, t.Version, t.NewImage, t.Source.Port); err != nil {
			return err
		}
		if err := t.confirmLimit(appService, app); err != nil {
			return err
		}
		addr, err := query("port", app, "8080/tcp")
		if err != nil || strings.TrimSpace(addr) != fmt.Sprintf("127.0.0.1:%d", t.Source.Port) {
			return errors.New("incorrect published port")
		}
		return nil
	})
}

const idleCheck = `const fs=require('node:fs');
for(const file of ['/proc/net/tcp','/proc/net/tcp6']){
 if(file.endsWith('6')&&!fs.existsSync(file)) continue;
 for(const line of fs.readFileSync(file,'utf8').split('\n').slice(1)){
 const cols=line.trim().split(/\s+/);
 if(cols[1]?.endsWith(':1F90')&&!['0A','06'].includes(cols[3])) process.exit(1);
 }
}`

func (t *transaction) checkCandidate(app, db string) error {
	c := transaction{Source: installation{Project: t.Target}, App: app, DB: db}
	if err := c.checkVolumes(); err != nil {
		return err
	}
	if connected, err := connection(app); err != nil || !connected {
		return errors.New("candidate staging mounts missing or changed")
	}
	created, err := query("volume", "inspect", "-f", "{{.CreatedAt}}", t.Target+"_app_data")
	if err != nil || created == "" {
		return errors.New("candidate media volume unavailable")
	}
	t.MediaCreated = created
	return nil
}
