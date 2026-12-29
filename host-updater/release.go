package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const protocol = 7
const appUID = 1001
const archiveLimit = 128 << 20

var canonical = regexp.MustCompile(`^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$`)
var commitID = regexp.MustCompile(`^[a-f0-9]{40}$`)
var repoName = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,38}/[a-z0-9][a-z0-9._-]{0,99}$`)

type policy struct {
	Repo      string `json:"repo"`
	Key       string `json:"key"`
	Installed string `json:"installed"`
	Commit    string `json:"commit"`
	Mode      string `json:"mode"`
}
type release struct {
	Protocol int    `json:"protocol"`
	Repo     string `json:"repo"`
	Version  string `json:"version"`
	Tag      string `json:"tag"`
	Commit   string `json:"commit"`
	Digest   string `json:"sha256"`
	Expires  string `json:"expires"`
}
type request struct {
	Protocol int    `json:"protocol"`
	Repo     string `json:"repo"`
	Version  string `json:"version"`
	Tag      string `json:"tag"`
	Commit   string `json:"commit"`
	Nonce    string `json:"nonce"`
}

func newer(next, old string) bool {
	if !canonical.MatchString(next) || !canonical.MatchString(old) {
		return false
	}
	a, b := strings.Split(next, "."), strings.Split(old, ".")
	for i := range a {
		x, _ := strconv.Atoi(a[i])
		y, _ := strconv.Atoi(b[i])
		if x != y {
			return x > y
		}
	}
	return false
}

// Signed release information lapses. Without this, whoever controls delivery
// could keep offering an old release as the newest one for ever. The check
// depends on the host clock, which the operator must keep correct.
func current(expires string) error {
	until, err := time.Parse("2006-01-02T15:04:05Z", expires)
	if err != nil {
		return errors.New("release carries no valid expiry")
	}
	if !time.Now().Before(until) {
		return errors.New("signed release information has expired; obtain a current release and check the host clock")
	}
	return nil
}

// Exact re-encoding also rejects duplicate, case-folded and unknown keys.
func decode(raw []byte, v any) error {
	if err := json.Unmarshal(raw, v); err != nil {
		return err
	}
	expected, err := json.Marshal(v)
	if err != nil || !bytes.Equal(raw, expected) {
		return errors.New("noncanonical JSON")
	}
	return nil
}
func authorize(dir string) (release, error) { return signedRelease(dir, "") }
func signedRelease(dir, installed string) (release, error) {
	var m release
	var p policy
	raw, err := read(dir+"/policy.json", 0)
	if err != nil {
		return m, err
	}
	if err = decode(raw, &p); err != nil {
		return m, err
	}
	if p.Key != anchor || p.Repo != repository || p.Mode != "archive" || !repoName.MatchString(p.Repo) || !commitID.MatchString(p.Commit) {
		return m, errors.New("invalid host policy or unsupported installation mode")
	}
	key, err := hex.DecodeString(p.Key)
	if err != nil || len(key) != ed25519.PublicKeySize {
		return m, errors.New("invalid pinned key")
	}
	manifest, err := read(dir+"/release.json", 0)
	if err != nil {
		return m, err
	}
	sig, err := read(dir+"/release.sig", 0)
	if err != nil {
		return m, err
	}
	if !ed25519.Verify(key, manifest, sig) {
		return m, errors.New("invalid release signature")
	}
	if err = decode(manifest, &m); err != nil {
		return m, err
	}
	if installed != "" && installed != p.Installed {
		return m, errors.New("installed version disagrees with policy")
	}
	if m.Protocol != protocol || m.Repo != p.Repo || m.Commit != p.Commit || m.Tag != "v"+m.Version || !newer(m.Version, p.Installed) {
		return m, errors.New("release not authorized by host policy")
	}
	if err = current(m.Expires); err != nil {
		return m, err
	}
	// A policy left over from an earlier transition cannot authorize a release
	// for an installation that has since moved on.
	active, err := readInstallation(dir)
	if err != nil && !os.IsNotExist(err) {
		return m, err
	}
	if err == nil && active.Version != p.Installed {
		return m, errors.New("host policy is for a different installed version")
	}
	floor, err := read(dir+"/highest", 0)
	if installed != "" {
		if err != nil || string(floor) != m.Version || trusted(dir+"/candidate-"+m.Commit) != nil {
			return m, errors.New("release has not been staged")
		}
		return m, nil
	}
	if err == nil && !newer(m.Version, string(floor)) && !(string(floor) == m.Version && stagedCommit(dir, m)) {
		return m, errors.New("replay or downgrade")
	}
	if err != nil && !os.IsNotExist(err) {
		return m, err
	}
	return m, nil
}

// The same signed commit may be staged again after an interruption. A second
// commit with that version, or any lower version, is still a replay.
func stagedCommit(dir string, m release) bool {
	commit, err := read(dir+"/staged", 0)
	if os.IsNotExist(err) { // Staged before this record existed.
		return trusted(dir+"/candidate-"+m.Commit) == nil
	}
	return err == nil && string(commit) == m.Commit
}
func verifiedBytes(dir string, m release) ([]byte, error) {
	f, err := regular(dir+"/release.tar.gz", 0, archiveLimit)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, archiveLimit+1))
	if err != nil || len(b) > archiveLimit {
		return nil, errors.New("invalid archive size")
	}
	sum := sha256.Sum256(b)
	if hex.EncodeToString(sum[:]) != m.Digest {
		return nil, errors.New("archive digest mismatch")
	}
	return b, nil
}
