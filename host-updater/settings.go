package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
)

// The deployment settings an upgrade carries over. The file is root-owned and
// written only by an operator. It is deliberately not Compose: it cannot add a
// mount, a privilege, a port, an image or a path.
const settingsFile = "deployment.json"

const (
	minAppMemory      int64 = 1 << 30
	minDatabaseMemory int64 = 256 << 20
	maxMemory         int64 = 1 << 40
)

type limits struct {
	AppMemory      int64 `json:"appMemoryBytes"`
	DatabaseMemory int64 `json:"databaseMemoryBytes"`
}

func (l limits) valid() error {
	if l.AppMemory != 0 && (l.AppMemory < minAppMemory || l.AppMemory > maxMemory) {
		return errors.New("appMemoryBytes must be 0 (no limit) or from 1 GiB to 1 TiB")
	}
	if l.DatabaseMemory != 0 && (l.DatabaseMemory < minDatabaseMemory || l.DatabaseMemory > maxMemory) {
		return errors.New("databaseMemoryBytes must be 0 (no limit) or from 256 MiB to 1 TiB")
	}
	return nil
}

// An absent file declares that neither container has a limit.
func readLimits(private string) (limits, error) {
	var l limits
	if _, err := os.Lstat(private + "/" + settingsFile); os.IsNotExist(err) {
		return l, nil
	}
	raw, err := read(private+"/"+settingsFile, 0)
	if err != nil {
		return l, err
	}
	if decode(raw, &l) != nil {
		return l, errors.New(`invalid deployment.json: use exactly {"appMemoryBytes":N,"databaseMemoryBytes":N} without spaces`)
	}
	return l, l.valid()
}

// What Docker reports for a running container, limited to what matters here.
type hostConfig struct {
	Memory, MemorySwap, MemoryReservation, NanoCpus, CpuQuota, CpuShares int64
	CpusetCpus, PidMode, UsernsMode                                      string
	Privileged                                                           bool
	CapAdd                                                               []string
	Devices                                                              []any
}

// Refuse anything the candidate would silently lose.
func unsupported(kind string, c hostConfig) error {
	found := []string{}
	for name, set := range map[string]bool{
		"CPU limit or pinning":           c.NanoCpus != 0 || c.CpuQuota != 0 || c.CpusetCpus != "" || c.CpuShares != 0,
		"swap limit":                     c.MemorySwap != 0 && c.MemorySwap != 2*c.Memory,
		"memory reservation":             c.MemoryReservation != 0,
		"privileged mode":                c.Privileged,
		"added capabilities":             len(c.CapAdd) != 0,
		"devices":                        len(c.Devices) != 0,
		"host process or user namespace": c.PidMode != "" || c.UsernsMode != "",
	} {
		if set {
			found = append(found, name)
		}
	}
	if len(found) == 0 {
		return nil
	}
	slices.Sort(found)
	return fmt.Errorf("the %s container has settings an upgrade cannot keep (%s); remove them from your override file, recreate it, then run this again", kind, strings.Join(found, ", "))
}

func declared(kind, field string, running, wanted int64) error {
	if running == wanted {
		return nil
	}
	return fmt.Errorf("the %s memory limit is %d bytes but %s says %d (0 means no limit); run adopt-settings to keep the running value, or change the container first. Nothing was changed", kind, running, settingsFile+" "+field, wanted)
}

// Names set on the running application which the candidate would not get.
// Values are never printed.
func lostEnvironment(running, image []string, runtime []byte) []string {
	// Set by candidate.yml itself, or a default that only matters before setup.
	known := map[string]string{}
	for _, name := range []string{"DATABASE_URL", "SESSION_SECRET", "MONDOIR_CM_DATA_DIR", "DATA_DIR", "NODE_ENV", "PORT", "DEFAULT_CURRENCY", "DEFAULT_LANGUAGE", "MONDOIR_UPDATER_DIR"} {
		known[name] = ""
	}
	builtIn := map[string]bool{}
	for _, entry := range image {
		builtIn[entry] = true
	}
	given := map[string]string{}
	lines := bufio.NewScanner(strings.NewReader(string(runtime)))
	for lines.Scan() {
		name, value, ok := strings.Cut(strings.TrimSpace(lines.Text()), "=")
		if !ok || strings.HasPrefix(name, "#") {
			continue
		}
		given[strings.TrimSpace(strings.TrimPrefix(name, "export "))] = value
	}
	lost := []string{}
	for _, entry := range running {
		name, value, _ := strings.Cut(entry, "=")
		if _, fixed := known[name]; fixed || builtIn[entry] {
			continue
		}
		written, ok := given[name]
		// Quoting and interpolation are Compose's to resolve: compare plain values only.
		if ok && (strings.ContainsAny(written, "\"'$#\\") || written == value) {
			continue
		}
		// An empty value and an absent one are the same to the application.
		if !ok && value == "" {
			continue
		}
		lost = append(lost, name)
	}
	slices.Sort(lost)
	return lost
}

func inspected(id, format string, v any) error {
	raw, err := inspect(id, format)
	if err != nil {
		return err
	}
	return json.Unmarshal([]byte(raw), v)
}

// The settings of both running containers, refused when any cannot be kept.
func (t *transaction) running(private string) (limits, error) {
	var l limits
	var app, db hostConfig
	if err := inspected(t.App, "{{json .HostConfig}}", &app); err != nil {
		return l, err
	}
	if err := inspected(t.DB, "{{json .HostConfig}}", &db); err != nil {
		return l, err
	}
	if err := errors.Join(unsupported(appService, app), unsupported(dbService, db)); err != nil {
		return l, err
	}
	var env, imageEnv []string
	if err := inspected(t.App, "{{json .Config.Env}}", &env); err != nil {
		return l, err
	}
	image, err := inspect(t.App, "{{.Image}}")
	if err != nil {
		return l, err
	}
	raw, err := query("image", "inspect", "-f", "{{json .Config.Env}}", image)
	if err != nil || json.Unmarshal([]byte(raw), &imageEnv) != nil {
		return l, errors.New("cannot read the application image environment")
	}
	runtime, err := read(private+"/runtime.env", 0)
	if err != nil {
		return l, err
	}
	if lost := lostEnvironment(env, imageEnv, runtime); len(lost) != 0 {
		return l, fmt.Errorf("private/runtime.env lacks or differs for settings the application is running with: %s. Copy them from your .env or override file", strings.Join(lost, ", "))
	}
	return limits{app.Memory, db.Memory}, nil
}

// Before anything changes: what runs must be what was declared.
func (t *transaction) checkSettings(private string) error {
	wanted, err := readLimits(private)
	if err != nil {
		return err
	}
	found, err := t.running(private)
	if err != nil {
		return err
	}
	if err = errors.Join(
		declared(appService, "appMemoryBytes", found.AppMemory, wanted.AppMemory),
		declared(dbService, "databaseMemoryBytes", found.DatabaseMemory, wanted.DatabaseMemory),
	); err != nil {
		return err
	}
	t.Limits = &wanted
	return nil
}

// The operator's explicit step: record what the running containers have.
func adoptSettings(private string) error {
	var t transaction
	if err := t.identify(private); err != nil {
		return err
	}
	found, err := t.running(private)
	if err != nil {
		return err
	}
	if err = found.valid(); err != nil {
		return err
	}
	b, err := json.Marshal(found)
	if err != nil {
		return err
	}
	if err = publish(private, settingsFile, b, 0600); err != nil {
		return err
	}
	fmt.Printf("recorded %s\n", b)
	return nil
}

// After a start, the new containers must really have the limits.
func (t *transaction) confirmLimit(kind, id string) error {
	if t.Limits == nil { // Prepared by an updater which did not carry limits.
		return nil
	}
	var c hostConfig
	if err := inspected(id, "{{json .HostConfig}}", &c); err != nil {
		return err
	}
	wanted := t.Limits.AppMemory
	if kind == dbService {
		wanted = t.Limits.DatabaseMemory
	}
	if c.Memory != wanted {
		return fmt.Errorf("the new %s container does not have the declared memory limit", kind)
	}
	return nil
}
