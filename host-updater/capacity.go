package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
)

const reserve = 256 << 20
const maxMeasured = 1 << 50

type capacity struct {
	Database  int64 `json:"databaseBytes"`
	Data      int64 `json:"dataBytes"`
	Required  int64 `json:"requiredBytes"`
	Available int64 `json:"availableBytes"`
}

// A conservative common budget also covers deployments where dump and volumes
// share a device. Recheck after the build. ENOSPC still aborts the isolated trial.
func budget(db, files, free int64) (capacity, error) {
	if db <= 0 || files < 0 || free < 0 || db > maxMeasured || files > maxMeasured || free > maxMeasured {
		return capacity{}, errors.New("invalid capacity measurement")
	}
	return capacity{db, files, 4*db + files + reserve, free}, nil
}
func (c capacity) ensure() error {
	if c.Available < c.Required {
		return fmt.Errorf("insufficient recovery space: %d required, %d available", c.Required, c.Available)
	}
	return nil
}

const measure = `const fs=require('node:fs/promises');
async function scan(path){let bytes=4096;for await(const e of await fs.opendir(path)){
 const p=path+'/'+e.name;if(e.isDirectory()){bytes+=await scan(p);continue}
 if(!e.isFile())throw Error('invalid entry');const s=await fs.lstat(p);if(s.nlink!==1)throw Error('linked entry');bytes+=Math.ceil(s.size/4096)*4096+4096;
}return bytes}
(async()=>{const s=await fs.statfs('/app/data');console.log(JSON.stringify({data:await scan('/app/data'),free:s.bavail*s.bsize}))})()`

func (t *transaction) capacity(private string) (capacity, error) {
	var disk syscall.Statfs_t
	if err := syscall.Statfs(private, &disk); err != nil {
		return capacity{}, err
	}
	raw, err := query("exec", t.App, "node", "-e", measure)
	if err != nil {
		return capacity{}, err
	}
	var m struct{ Data, Free int64 }
	if json.Unmarshal([]byte(raw), &m) != nil {
		return capacity{}, errors.New("cannot measure application volume")
	}
	size, err := sql(t.DB, `SELECT pg_database_size(current_database())`)
	if err != nil {
		return capacity{}, err
	}
	n, err := strconv.ParseInt(size, 10, 64)
	if err != nil {
		return capacity{}, err
	}
	return budget(n, m.Data, min(m.Free, int64(disk.Bavail)*int64(disk.Bsize)))
}
func (t *transaction) identify(private string) error {
	var err error
	if t.Source, err = readInstallation(private); err != nil {
		return err
	}
	s := &t.Source
	if t.App, err = service(s.Project, appService); err != nil {
		return err
	}
	if t.DB, err = service(s.Project, dbService); err != nil {
		return err
	}
	if err = binding(t.App, s.Port); err != nil {
		return err
	}
	if _, err = connection(t.App); err != nil {
		return err
	}
	return t.checkVolumes()
}
func prepareLarge(private, status string, offer *request) error {
	var t transaction
	if err := t.identify(private); err != nil {
		return err
	}
	c, err := t.capacity(private)
	if err != nil {
		return err
	}
	// The root operator selects the external workflow. The GUI may only echo
	// this short-lived nonce; it cannot authorize an upgrade or change its source.
	hb := heartbeat{Protocol: protocol, Alive: time.Now().UTC(), Capacity: &c}
	if c.ensure() == nil {
		hb.Offer = offer
	}
	b, err := json.Marshal(hb)
	if err != nil {
		return err
	}
	if err = publish(status, "heartbeat.json", b, 0644); err != nil {
		return err
	}
	return c.ensure()
}
func (t *transaction) progress(phase string) error {
	b, err := json.Marshal(map[string]string{"state": phase, "point": t.Target, "version": t.Version, "updatedAt": time.Now().UTC().Format(time.RFC3339)})
	if err != nil {
		return err
	}
	return publish(filepath.Join(t.Directory, "..", "..", "status"), "recovery.json", b, 0644)
}
func (t *transaction) checkpoint(phase string) error {
	select {
	case <-t.stop:
		return errors.New("operator cancelled before cutover")
	default:
		return t.progress(phase)
	}
}
func (t *transaction) watch() func() {
	t.stop = make(chan os.Signal, 1)
	signal.Notify(t.stop, os.Interrupt, syscall.SIGTERM)
	return func() { signal.Stop(t.stop) }
}
