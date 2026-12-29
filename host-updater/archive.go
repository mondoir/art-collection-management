package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"errors"
	"io"
	"os"
	"path"
	"strings"
	"syscall"
	"unicode"
	"unicode/utf8"
)

const maxExpanded = 512 << 20
const maxEntries = 25000

// Both passes use the same parser on the same authenticated bytes. Never
// delegate extraction to a different interpreter with different path rules.
func walkArchive(b []byte, m release, out *os.Root) error {
	source := bytes.NewReader(b)
	gz, err := gzip.NewReader(source)
	if err != nil {
		return err
	}
	defer gz.Close()
	gz.Multistream(false)
	limit := &io.LimitedReader{R: gz, N: maxExpanded + 1}
	tr := tar.NewReader(limit)
	prefix := "collection-manager-" + m.Version + "/"
	seen := map[string]bool{}
	versionOK := false
	for index := 0; index < maxEntries; index++ {
		h, err := tr.Next()
		if err == io.EOF {
			if index == 0 || !versionOK {
				return errors.New("missing release identity")
			}
			padding, err := io.ReadAll(io.LimitReader(limit, 10241))
			if err != nil || len(padding) > 10240 || len(bytes.Trim(padding, "\x00")) != 0 || limit.N <= 0 || source.Len() != 0 {
				return errors.New("invalid archive trailer")
			}
			return nil
		}
		if err != nil {
			return err
		}
		if index == 0 {
			if h.Typeflag != tar.TypeXGlobalHeader || h.PAXRecords["comment"] != m.Commit {
				return errors.New("git archive commit mismatch")
			}
			continue
		}
		if h.Typeflag != tar.TypeDir && h.Typeflag != tar.TypeReg || h.Linkname != "" || h.Mode&07000 != 0 || h.Size < 0 || h.Size > maxExpanded {
			return errors.New("unsafe archive type")
		}
		for k := range h.PAXRecords {
			if k != "path" && k != "mtime" {
				return errors.New("unsupported PAX extension")
			}
		}
		if !strings.HasPrefix(h.Name, prefix) {
			return errors.New("unexpected release prefix")
		}
		name := strings.TrimPrefix(h.Name, prefix)
		if h.Typeflag == tar.TypeDir {
			if h.Size != 0 {
				return errors.New("directory payload")
			}
			if name == "" {
				continue
			}
			name = strings.TrimSuffix(name, "/")
		}
		lower := strings.ToLower(name)
		top := strings.SplitN(lower, "/", 2)[0]
		if name == "" || len(name) > 1024 || !utf8.ValidString(name) || strings.IndexFunc(name, unicode.IsControl) >= 0 || strings.ContainsAny(name, `\:`) || path.Clean(name) != name || !validPath(name) || seen[lower] || top == ".git" || top == ".env" || top == ".updater-state" || top == "data" || top == "backups" || top == "docker-compose.override.yml" {
			return errors.New("unsafe or duplicate archive path")
		}
		seen[lower] = true
		if h.Typeflag == tar.TypeDir {
			if out != nil {
				if err := out.Mkdir(name, 0755); err != nil {
					return err
				}
			}
			continue
		}
		if name == "VERSION" && out == nil {
			v, err := io.ReadAll(io.LimitReader(tr, 64))
			if err != nil || string(v) != m.Version && string(v) != m.Version+"\n" {
				return errors.New("archive version mismatch")
			}
			versionOK = true
			continue
		}
		if name == "VERSION" {
			versionOK = true
		}
		if out != nil {
			mode := os.FileMode(0644)
			if h.Mode&0111 != 0 {
				mode = 0755
			}
			f, err := out.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY|syscall.O_NOFOLLOW, mode)
			if err != nil {
				return err
			}
			_, err = io.CopyN(f, tr, h.Size)
			if err == nil {
				err = f.Sync()
			}
			if e := f.Close(); err == nil {
				err = e
			}
			if err != nil {
				return err
			}
		}
	}
	return errors.New("too many archive entries")
}
func validPath(n string) bool {
	return !strings.HasPrefix(n, "/") && n != "." && n != ".." && !strings.HasPrefix(n, "../")
}
