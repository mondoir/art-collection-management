package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

const statusTarget = "/app/updater-status-v7"
const inboxTarget = "/app/updater-inbox-v7"

// The active identity decides what every later command may touch. It moves only
// from the transaction's own source to its own verified candidate.
func readInstallation(private string) (installation, error) {
	var s installation
	raw, err := read(private+"/installation.json", 0)
	if err != nil {
		return s, err
	}
	if decode(raw, &s) != nil || !projectName.MatchString(s.Project) || s.Port < 1 || s.Port > 65535 || !canonical.MatchString(s.Version) {
		return s, errors.New("invalid installation identity")
	}
	return s, nil
}

// Called after the journal says committed and before the recovery lock is
// removed, so an interruption here is replayed by recover.
func (t *transaction) publishIdentity(private string) error {
	current, err := readInstallation(private)
	if err != nil {
		return err
	}
	next := installation{t.Target, t.Source.Port, t.Version}
	if current == next {
		return nil
	}
	if current != t.Source {
		return errors.New("active installation is neither the source nor the candidate; manual reconciliation required")
	}
	raw, err := json.Marshal(next)
	if err != nil {
		return err
	}
	return publish(private, "installation.json", raw, 0600)
}

type mount struct {
	Type, Source, Destination string
	RW                        bool
}

// Classify every mount of the running application. Nothing here is copied to
// the candidate: its two host mounts are fixed text in candidate.yml. The
// check refuses a source whose mounts the operator has not accounted for.
func classify(mounts []mount, base string) (connected bool, err error) {
	fixed := map[string]mount{
		statusTarget: {"bind", base + "/status", statusTarget, false},
		inboxTarget:  {"bind", base + "/inbox", inboxTarget, true},
	}
	found := 0
	for _, m := range mounts {
		switch m.Destination {
		case "/app/data": // Verified by checkVolumes.
		case "/app/updater-state": // Retired shared directory. Never carried forward.
		case statusTarget, inboxTarget:
			if m != fixed[m.Destination] {
				return false, fmt.Errorf("unsupported host mount at %s", m.Destination)
			}
			found++
		default:
			return false, fmt.Errorf("unexpected application mount at %s", m.Destination)
		}
	}
	return found == len(fixed), nil
}
func connection(app string) (bool, error) {
	raw, err := inspect(app, "{{json .Mounts}}")
	if err != nil {
		return false, err
	}
	var mounts []mount
	if json.Unmarshal([]byte(raw), &mounts) != nil {
		return false, errors.New("cannot read application mounts")
	}
	return classify(mounts, baseDir())
}
func candidateConfig(image, db string, l limits) string {
	limit := func(bytes int64) string {
		if bytes == 0 {
			return ""
		}
		return fmt.Sprintf("    mem_limit: %d\n", bytes)
	}
	return strings.NewReplacer("@IMAGE@", image, "@DB@", db, "@HOST@", baseDir(),
		"@DB_LIMIT@\n", limit(l.DatabaseMemory), "@APP_LIMIT@\n", limit(l.AppMemory)).Replace(template)
}

// Read-only report for the operator before staging or upgrading.
func preflight(private string) error {
	var t transaction
	if err := t.identify(private); err != nil {
		return err
	}
	image, err := inspect(t.App, "{{.Image}}")
	if err != nil {
		return err
	}
	if err = t.checkSettings(private); err != nil {
		return err
	}
	s := t.Source
	if err = probe(s.Project, t.App, t.DB, s.Version, image, s.Port); err != nil {
		return err
	}
	fmt.Printf("project %s, version %s, port %d: verified\n", s.Project, s.Version, s.Port)
	connected, err := connection(t.App)
	if err != nil {
		return err
	}
	if !connected {
		return errors.New("staging is not connected: the application needs the status and inbox mounts from deploy/staging.compose.yml")
	}
	fmt.Println("staging mounts: connected")
	return nil
}
