package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const appService = "collection-manager"
const dbService = "postgres"
const dbUser = "mondoir"
const database = "mondoir_cm"
const probeTimeout = 90 * time.Second

var dockerID = regexp.MustCompile(`^[0-9a-f]{64}$`)
var projectName = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,55}$`)

// Run fixed argument vectors against the local daemon. Do not inherit Docker
// contexts, Compose overrides or CLI plugins from the invoking user.
func stream(in io.Reader, out io.Writer, args ...string) error {
	bin := "/usr/bin/docker"
	if _, err := os.Stat(bin); os.IsNotExist(err) {
		bin = "/usr/local/bin/docker"
	}
	timeout := 30 * time.Second
	switch args[0] {
	case "build", "run":
		timeout = 45 * time.Minute
	case "exec":
		if in != nil || args[2] == "pg_dump" {
			timeout = 2 * time.Hour
		}
	case "stop", "compose":
		timeout = 3 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, append([]string{"--host", "unix:///var/run/docker.sock"}, args...)...)
	cmd.Env = []string{"PATH=/usr/local/bin:/usr/bin:/bin", "HOME=/root", "DOCKER_CONFIG=/root/.docker", "COMPOSE_DISABLE_ENV_FILE=1"}
	cmd.Dir = "/"
	cmd.Stdin = in
	cmd.Stdout = out
	// CLI errors and inspect output may contain operator credentials.
	if err := cmd.Run(); err != nil {
		operation := args[0]
		if operation == "exec" && len(args) > 2 {
			if args[1] == "-i" {
				operation = "restore"
			} else {
				operation += " " + args[2]
			}
		}
		return fmt.Errorf("docker %s failed: %w", operation, err)
	}
	return nil
}

type limitedOutput struct{ buffer bytes.Buffer }

func (w *limitedOutput) Write(p []byte) (int, error) {
	if w.buffer.Len()+len(p) > 1<<20 {
		return 0, errors.New("oversized docker response")
	}
	return w.buffer.Write(p)
}
func query(args ...string) (string, error) {
	var b limitedOutput
	err := stream(nil, &b, args...)
	return strings.TrimSpace(b.buffer.String()), err
}
func action(args ...string) error { return stream(nil, io.Discard, args...) }
func service(project, kind string) (string, error) {
	id, err := query("ps", "-aq", "--no-trunc", "--filter", "label=com.docker.compose.project="+project, "--filter", "label=com.docker.compose.service="+kind)
	if err != nil || !dockerID.MatchString(id) {
		return "", fmt.Errorf("expected exactly one %s in %s", kind, project)
	}
	return id, nil
}
func inspect(id, format string) (string, error) {
	return query("inspect", "--type", "container", "-f", format, id)
}
func binding(id string, port int) error {
	s, err := inspect(id, `{{json .HostConfig.PortBindings}}`)
	if err != nil {
		return err
	}
	var ports map[string][]struct{ HostIp, HostPort string }
	if err = json.Unmarshal([]byte(s), &ports); err != nil {
		return err
	}
	if port == 0 && len(ports) == 0 {
		return nil
	}
	b := ports["8080/tcp"]
	if len(ports) != 1 || len(b) != 1 || b[0].HostIp != "127.0.0.1" || b[0].HostPort != strconv.Itoa(port) {
		return errors.New("unexpected port binding")
	}
	return nil
}
func sql(id, statement string) (string, error) {
	return query("exec", id, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-U", dbUser, "-d", database, "-c", statement)
}
func waitFor(check func() error) error {
	deadline := time.Now().Add(probeTimeout)
	for {
		err := check()
		if err == nil || time.Now().After(deadline) {
			return err
		}
		time.Sleep(time.Second)
	}
}
func probe(project, app, db, version, image string, port int) error {
	for kind, expected := range map[string]string{appService: app, dbService: db} {
		id, err := service(project, kind)
		if err != nil || id != expected {
			return errors.New("container identity changed")
		}
	}
	current, err := inspect(app, "{{.Image}}")
	if err != nil || current != image {
		return errors.New("unexpected running image")
	}
	if err = binding(app, port); err != nil {
		return err
	}
	if err = binding(db, 0); err != nil {
		return err
	}
	body, err := query("exec", app, "wget", "-T", "3", "-qO-", "http://127.0.0.1:8080/api/healthz")
	if err != nil {
		return err
	}
	var health struct{ Status, Version string }
	if json.Unmarshal([]byte(body), &health) != nil || health.Status != "ok" || health.Version != version {
		return errors.New("wrong container health/version")
	}
	disk, err := query("exec", app, "cat", "/app/VERSION")
	if err != nil || disk != version {
		return errors.New("image version mismatch")
	}
	files, err := query("exec", app, "node", "-e", `console.log(require('fs').readdirSync('/app/drizzle').filter(n=>n.endsWith('.sql')).sort().join('\n'))`)
	if err != nil || files == "" {
		return errors.New("missing migrations")
	}
	applied, err := sql(db, "SELECT filename FROM _mondoir_migrations")
	if err != nil {
		return err
	}
	names := strings.Split(applied, "\n")
	slices.Sort(names)
	if files != strings.Join(names, "\n") {
		return errors.New("migration ledger mismatch")
	}
	return nil
}

// A failed Docker port bind can leave the stopped application partially
// reconfigured. Check the daemon's published endpoints before either restart.
// Docker still performs the authoritative bind and we verify it afterwards.
func checkPortOwner(port int, allowed string) error {
	ids, err := query("ps", "--no-trunc", "-q")
	if err != nil {
		return err
	}
	for _, id := range strings.Fields(ids) {
		if id == allowed {
			continue
		}
		raw, err := inspect(id, `{{json .NetworkSettings.Ports}}`)
		if err != nil {
			return err
		}
		var ports map[string][]struct{ HostIp, HostPort string }
		if err = json.Unmarshal([]byte(raw), &ports); err != nil {
			return err
		}
		for proto, endpoints := range ports {
			if !strings.HasSuffix(proto, "/tcp") {
				continue
			}
			for _, endpoint := range endpoints {
				if endpoint.HostPort == strconv.Itoa(port) && (endpoint.HostIp == "127.0.0.1" || endpoint.HostIp == "0.0.0.0" || endpoint.HostIp == "::" || endpoint.HostIp == "") {
					return errors.New("installation port occupied by another container; recovery lock retained")
				}
			}
		}
	}
	return nil
}
