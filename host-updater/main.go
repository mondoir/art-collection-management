package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

type heartbeat struct {
	Protocol int       `json:"protocolVersion"`
	Alive    time.Time `json:"aliveAt"`
	Applying bool      `json:"applying"`
	Locked   bool      `json:"manualRecoveryLocked"`
	Offer    *request  `json:"offer"`
	Capacity *capacity `json:"capacity,omitempty"`
}

const lifetime = 2 * time.Minute

func main() {
	if len(os.Args) != 2 || os.Geteuid() != 0 {
		fmt.Fprintln(os.Stderr, "operator only: mondoir-v7 discover|adopt-settings|preflight|prepare|prepare-large|stage|upgrade|recover")
		os.Exit(1)
	}
	if err := run(baseDir(), os.Args[1]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run(base, command string) error {
	private, status, inbox := base+"/private", base+"/status", base+"/inbox"
	for _, d := range []string{private, status} {
		if err := trusted(d); err != nil {
			return err
		}
	}
	priv, err := os.Lstat(private)
	if err != nil || priv.Mode().Perm() != 0700 {
		return errors.New("private must be mode 0700")
	}
	info, err := os.Lstat(inbox)
	if err != nil || !info.IsDir() || info.Mode().Perm() != 0700 || info.Sys().(*syscall.Stat_t).Uid != appUID {
		return errors.New("untrusted inbox layout")
	}
	// A kernel lock on the trusted directory dies with the process. The
	// durable recovery record, unlike this exclusion lock, survives reboot.
	guard, err := os.Open(private)
	if err != nil {
		return err
	}
	defer guard.Close()
	if err = syscall.Flock(int(guard.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return err
	}
	if err = absent(private + "/operator.lock"); err != nil {
		return err
	}
	if command == "recover" {
		return resume(private)
	}
	if err = absent(private + "/manual-recovery.lock"); err != nil {
		return err
	}
	if command == "discover" {
		return discover(private)
	}
	if command == "adopt-settings" {
		return adoptSettings(private)
	}
	if command == "preflight" {
		return preflight(private)
	}
	if command == "upgrade" {
		return upgrade(private)
	}
	m, err := authorize(private)
	if err != nil {
		return err
	}
	offer := request{protocol, m.Repo, m.Version, m.Tag, m.Commit, ""}
	switch command {
	case "prepare", "prepare-large":
		var nonce [16]byte
		rand.Read(nonce[:])
		offer.Nonce = hex.EncodeToString(nonce[:])
		if command == "prepare-large" {
			return prepareLarge(private, status, &offer)
		}
		return writeHeartbeat(status, &offer)
	case "stage":
		raw, err := read(status+"/heartbeat.json", 0)
		if err != nil {
			return err
		}
		var hb heartbeat
		if decode(raw, &hb) != nil || hb.Protocol != protocol || hb.Locked || hb.Applying || hb.Offer == nil || time.Since(hb.Alive) < 0 || time.Since(hb.Alive) > lifetime {
			return errors.New("missing or expired operator offer")
		}
		offer.Nonce = hb.Offer.Nonce
		if len(offer.Nonce) != 32 || offer != *hb.Offer {
			return errors.New("operator offer changed")
		}
		data, err := read(inbox+"/request-v7.json", appUID)
		if err != nil {
			return err
		}
		var received request
		if decode(data, &received) != nil || received != offer {
			return errors.New("request does not match authorized release")
		}
		if err := writeHeartbeat(status, nil); err != nil {
			return err
		}
		if err := stage(private, m); err != nil {
			if e := outcome(status, "failed", m.Version); e != nil {
				return errors.Join(err, e)
			}
			return err
		}
		return outcome(status, "staged", m.Version)
	default:
		return errors.New("only prepare and stage are supported")
	}
}
func writeHeartbeat(status string, offer *request) error {
	b, err := json.Marshal(heartbeat{Protocol: protocol, Alive: time.Now().UTC(), Offer: offer})
	if err != nil {
		return err
	}
	return publish(status, "heartbeat.json", b, 0644)
}
func outcome(status, state, version string) error {
	b, err := json.Marshal(map[string]string{"state": state, "targetVersion": version, "updatedAt": time.Now().UTC().Format(time.RFC3339), "message": "Host stage: " + state + ". No installation performed."})
	if err != nil {
		return err
	}
	return publish(status, "status.json", b, 0644)
}
func stage(private string, m release) error {
	b, err := verifiedBytes(private, m)
	if err != nil {
		return err
	}
	if err = walkArchive(b, m, nil); err != nil {
		return err
	}
	// An earlier attempt can stop at any point below. Its leftovers are never
	// reused: the candidate is always extracted again from verified bytes.
	leftovers, err := filepath.Glob(private + "/.verified-*")
	if err != nil {
		return err
	}
	for _, name := range leftovers {
		if err = os.RemoveAll(name); err != nil {
			return err
		}
	}
	if err = publish(private, "staged", []byte(m.Commit), 0600); err != nil {
		return err
	}
	dest := private + "/candidate-" + m.Commit
	if _, err = os.Lstat(dest); err == nil {
		if err = trusted(dest); err != nil {
			return err
		}
		if err = os.RemoveAll(dest); err != nil {
			return err
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	if err = extract(private, dest, b, m); err != nil {
		return err
	}
	return publish(private, "highest", []byte(m.Version), 0600)
}
func extract(private, dest string, b []byte, m release) error {
	var err error
	if err = absent(dest); err != nil {
		return err
	}
	tmp, err := os.MkdirTemp(private, ".verified-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	root, err := os.OpenRoot(tmp)
	if err != nil {
		return err
	}
	defer root.Close()
	if err = walkArchive(b, m, root); err != nil {
		return err
	}
	if err = flush(tmp); err != nil {
		return err
	}
	if err = os.Rename(tmp, dest); err != nil {
		return err
	}
	return flush(private)
}
