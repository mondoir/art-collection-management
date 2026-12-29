package main

import (
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
)

//go:embed candidate.yml
var template string

//go:embed copy-data.mjs
var copyProgram string

const recoveryLock = "manual-recovery.lock"
const journal = "journal.json"
const prepared = "prepared"
const captured = "captured"
const switching = "switching"
const committed = "committed"
const rolledBack = "rolled-back"

type installation struct {
	Project string `json:"project"`
	Port    int    `json:"port"`
	Version string `json:"version"`
}
type transaction struct {
	stop                                     chan os.Signal
	TrialDB, MediaCreated                    string
	Source                                   installation
	App, DB, Image, DatabaseImage, Volume    string
	Target, Version, NewImage, Commit, Phase string
	CandidateDBImage                         string
	Limits                                   *limits `json:",omitempty"`
	Directory                                string `json:"-"`
}

func (t *transaction) save(phase string) error {
	previous := t.Phase
	t.Phase = phase
	b, err := json.Marshal(t)
	if err == nil {
		err = publish(t.Directory, journal, b, 0600)
	}
	if err != nil {
		t.Phase = previous
	}
	return err
}
func (t *transaction) compose(live bool, args ...string) error {
	opts := []string{"compose", "--env-file", t.Directory + "/runtime.env", "-p", t.Target, "-f", t.Directory + "/compose.yml"}
	if live {
		opts = append(opts, "-f", t.Directory+"/live.yml")
	}
	return action(append(opts, args...)...)
}
func (t *transaction) initialize(private string) error {
	if err := t.identify(private); err != nil {
		return err
	}
	if err := t.checkSettings(private); err != nil {
		return err
	}
	s := &t.Source
	m, err := signedRelease(private, s.Version)
	if err != nil {
		return err
	}
	archive, err := verifiedBytes(private, m)
	if err != nil {
		return err
	}
	if err = walkArchive(archive, m, nil); err != nil {
		return err
	}
	if t.Image, err = inspect(t.App, "{{.Image}}"); err != nil {
		return err
	}
	if t.DatabaseImage, err = inspect(t.DB, "{{.Image}}"); err != nil {
		return err
	}
	if err = probe(s.Project, t.App, t.DB, s.Version, t.Image, s.Port); err != nil {
		return err
	}
	space, err := t.capacity(private)
	if err != nil {
		return err
	}
	if err = space.ensure(); err != nil {
		return err
	}
	var id [12]byte
	rand.Read(id[:])
	t.Target = "mcm" + hex.EncodeToString(id[:])
	t.Version = m.Version
	t.Commit = m.Commit
	t.Directory = private + "/" + t.Target
	if err = os.Mkdir(t.Directory, 0700); err != nil {
		return err
	}
	// Build from freshly authenticated bytes, not a mutable checkout or an old build tag.
	src := t.Directory + "/source"
	if err = extract(t.Directory, src, archive, m); err != nil {
		return err
	}
	image := t.Target + "-app:local"
	pg := t.Target + "-postgres:local"
	if err = action("build", "-t", image, "-f", src+"/deploy/Dockerfile", src); err != nil {
		return err
	}
	if t.NewImage, err = query("image", "inspect", "-f", "{{.Id}}", image); err != nil {
		return err
	}
	// Keep the source DB image intact for rollback. Build the trial from the signed release.
	if err = action("build", "-t", pg, "-f", src+"/deploy/Postgres.Dockerfile", src); err != nil {
		return err
	}
	if t.CandidateDBImage, err = query("image", "inspect", "-f", "{{.Id}}", pg); err != nil {
		return err
	}
	runtime, err := read(private+"/runtime.env", 0)
	if err != nil {
		return err
	}
	conf := candidateConfig(image, pg, *t.Limits)
	live := fmt.Sprintf("services:\n  collection-manager:\n    ports: ['127.0.0.1:%d:8080']\n", s.Port)
	for name, contents := range map[string]string{"runtime.env": string(runtime), "compose.yml": conf, "live.yml": live} {
		if err = publish(t.Directory, name, []byte(contents), 0600); err != nil {
			return err
		}
	}
	if err = t.compose(true, "config", "--quiet"); err != nil {
		return err
	}
	if err = t.save(prepared); err != nil {
		return err
	}
	return publish(private, recoveryLock, []byte(t.Target), 0600)
}
func upgrade(private string) error {
	var t transaction
	defer t.watch()()
	if err := t.initialize(private); err != nil {
		return err
	}
	if err := t.trial(private); err != nil {
		// No published port before this point. The original volumes are authoritative.
		if rollback := resume(private); rollback != nil {
			return errors.Join(err, rollback)
		}
		return fmt.Errorf("original installation verified after rollback: %w", err)
	}
	// Write ahead of exposing traffic. Once this succeeds the candidate may
	// contain acknowledged writes, so recovery must only move forward.
	if err := t.save(switching); err != nil {
		return err
	}
	return resume(private)
}
func resume(private string) error {
	name, err := read(private+"/"+recoveryLock, 0)
	if err != nil {
		return err
	}
	if !regexp.MustCompile(`^mcm[a-f0-9]{24}$`).Match(name) {
		return errors.New("unrecognized recovery record; manual intervention required")
	}
	dir := private + "/" + string(name)
	if err = trusted(dir); err != nil {
		return err
	}
	b, err := read(dir+"/"+journal, 0)
	if err != nil {
		return err
	}
	var t transaction
	if decode(b, &t) != nil || t.Target != string(name) {
		return errors.New("invalid recovery journal")
	}
	t.Directory = dir
	switch t.Phase {
	case prepared, captured, rolledBack:
		if err = t.rollback(); err != nil {
			return err
		}
		if err = t.save(rolledBack); err != nil {
			return err
		}
	case switching, committed:
		if err = t.activate(); err != nil {
			return err
		}
		if err = t.save(committed); err != nil {
			return err
		}
		if err = t.publishIdentity(private); err != nil {
			return err
		}
	default:
		return errors.New("unknown recovery phase")
	}
	if err = t.progress(t.Phase); err != nil {
		return err
	}
	if err = publish(private, "last-transaction", name, 0600); err != nil {
		return err
	}
	if err = os.Remove(private + "/" + recoveryLock); err != nil {
		return err
	}
	fmt.Printf("%s: %s\n", t.Target, t.Phase)
	return flush(private)
}
