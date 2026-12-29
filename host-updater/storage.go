package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
)

const maxRecord = 4096

// Only fixed children of non-replaceable, host-owned parents are used. The
// writable inbox is a leaf and no path below it is ever opened for writing.
func baseDir() string {
	if runtime.GOOS == "darwin" {
		return "/private/var/lib/mondoir-v7"
	}
	return "/var/lib/mondoir-v7"
}
func trusted(dir string) error {
	if !filepath.IsAbs(dir) || filepath.Clean(dir) != dir {
		return errors.New("invalid host path")
	}
	if dir != "/" {
		if err := trusted(filepath.Dir(dir)); err != nil {
			return err
		}
	}
	info, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !info.IsDir() || info.Mode().Perm()&0022 != 0 || info.Sys().(*syscall.Stat_t).Uid != 0 {
		return fmt.Errorf("unsafe host parent %s", dir)
	}
	return nil
}
func regular(file string, uid uint32, limit int64) (*os.File, error) {
	check := func(info os.FileInfo) bool {
		stat := info.Sys().(*syscall.Stat_t)
		return info.Mode().IsRegular() && stat.Nlink == 1 && stat.Uid == uid && info.Size() > 0 && info.Size() <= limit && info.Mode().Perm()&0022 == 0
	}
	before, err := os.Lstat(file)
	if err != nil {
		return nil, err
	}
	if !check(before) {
		return nil, errors.New("unsafe or oversized input")
	}
	f, err := os.OpenFile(file, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	after, err := f.Stat()
	if err != nil || !os.SameFile(before, after) || !check(after) {
		f.Close()
		return nil, errors.New("input changed")
	}
	return f, nil
}
func read(file string, uid uint32) ([]byte, error) {
	f, err := regular(file, uid, maxRecord)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxRecord+1))
	if err != nil || len(data) > maxRecord {
		return nil, errors.New("invalid record size")
	}
	return data, nil
}
func flush(dir string) error {
	f, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer f.Close()
	return f.Sync()
}
func publish(dir, name string, b []byte, mode os.FileMode) error {
	if err := trusted(dir); err != nil {
		return err
	}
	dest := filepath.Join(dir, name)
	if info, e := os.Lstat(dest); e == nil {
		if !info.Mode().IsRegular() || info.Sys().(*syscall.Stat_t).Uid != 0 || info.Sys().(*syscall.Stat_t).Nlink != 1 {
			return errors.New("unsafe output")
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	f, err := os.CreateTemp(dir, ".record-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(b)
	if err == nil {
		err = f.Chmod(mode)
	}
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	if err = os.Rename(f.Name(), dest); err != nil {
		return err
	}
	return flush(dir)
}
func absent(name string) error {
	_, e := os.Lstat(name)
	if os.IsNotExist(e) {
		return nil
	}
	return fmt.Errorf("blocked by existing or inaccessible %s", filepath.Base(name))
}
