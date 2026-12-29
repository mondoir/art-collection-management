package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Linked into the operator executable in the protected release build. Never trust
// a key fetched from the candidate or supplied by the application.
var anchor string

const repository = "mondoir/art-collection-management"
const api = "https://api.github.com/repos/" + repository + "/releases/latest"
const download = "https://github.com/" + repository + "/releases/download/"
const metadataLimit = 1 << 20
const sbomLimit = 16 << 20

type githubRelease struct {
	Tag        string `json:"tag_name"`
	Draft      *bool  `json:"draft"`
	Prerelease *bool  `json:"prerelease"`
	Published  string `json:"published_at"`
	Assets     []struct {
		Name  string `json:"name"`
		URL   string `json:"browser_download_url"`
		State string `json:"state"`
		Size  int    `json:"size"`
	} `json:"assets"`
}

func assetRedirect(req *http.Request, via []*http.Request) error {
	u := req.URL
	if len(via) != 1 || via[0].URL.Host != "github.com" || u.Scheme != "https" || u.Host != "release-assets.githubusercontent.com" || u.User != nil || u.Fragment != "" {
		return errors.New("unexpected GitHub redirect")
	}
	return nil
}
func fetchAsset(ctx context.Context, client *http.Client, raw string, limit int) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, raw, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mondoir-host-updater/7")
	res, err := client.Do(req)
	if err != nil {
		return nil, errors.New("GitHub transfer failed")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || res.ContentLength > int64(limit) || res.Header.Get("Content-Encoding") != "" {
		return nil, errors.New("unexpected GitHub status, encoding or size")
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, int64(limit)+1))
	if err != nil || len(b) == 0 || len(b) > limit {
		return nil, errors.New("invalid GitHub response")
	}
	return b, nil
}

type bundle struct {
	manifest, sig, archive []byte
	policy                 policy
}

func acquire(ctx context.Context, client *http.Client, installed string, key ed25519.PublicKey) (bundle, error) {
	var out bundle
	if len(key) != ed25519.PublicKeySize {
		return out, errors.New("missing release trust anchor")
	}
	raw, err := fetchAsset(ctx, client, api, metadataLimit)
	if err != nil {
		return out, err
	}
	var info githubRelease
	if json.Unmarshal(raw, &info) != nil || info.Draft == nil || *info.Draft || info.Prerelease == nil || *info.Prerelease || info.Published == "" || !strings.HasPrefix(info.Tag, "v") || !newer(info.Tag[1:], installed) {
		return out, errors.New("no newer published release")
	}
	tag := info.Tag
	archiveName := tag + "-release.tar.gz"
	assets := map[string]int{}
	for _, a := range info.Assets {
		if a.State != "uploaded" || a.Size <= 0 || assets[a.Name] != 0 || a.URL != download+tag+"/"+url.PathEscape(a.Name) {
			return out, errors.New("inconsistent release assets")
		}
		assets[a.Name] = a.Size
	}
	get := func(name string, limit int) ([]byte, error) {
		size := assets[name]
		if size == 0 || size > limit {
			return nil, errors.New("required release asset missing or oversized: " + name)
		}
		b, err := fetchAsset(ctx, client, download+tag+"/"+name, limit)
		if err != nil || len(b) != size {
			return nil, errors.New("incomplete asset: " + name)
		}
		return b, nil
	}
	if out.manifest, err = get("release.json", 4096); err != nil {
		return out, err
	}
	if out.sig, err = get("release.sig", ed25519.SignatureSize); err != nil {
		return out, err
	}
	var m release
	if !ed25519.Verify(key, out.manifest, out.sig) || decode(out.manifest, &m) != nil || m.Protocol != protocol || m.Repo != repository || m.Tag != tag || m.Version != tag[1:] || !commitID.MatchString(m.Commit) {
		return out, errors.New("untrusted release identity")
	}
	if err = current(m.Expires); err != nil {
		return out, err
	}
	sums, err := get("SHA256SUMS", 4096)
	if err != nil {
		return out, err
	}
	signature, err := get("SHA256SUMS.sig", ed25519.SignatureSize)
	if err != nil || !ed25519.Verify(key, sums, signature) {
		return out, errors.New("invalid checksum signature")
	}
	sbom, err := get("sbom.cdx.json", sbomLimit)
	if err != nil || !json.Valid(sbom) {
		return out, errors.New("missing or malformed SBOM")
	}
	if out.archive, err = get(archiveName, archiveLimit); err != nil {
		return out, err
	}
	for name, b := range map[string][]byte{archiveName: out.archive, "sbom.cdx.json": sbom, "release.json": out.manifest, "release.sig": out.sig} {
		sum := fmt.Sprintf("%x", sha256.Sum256(b))
		line := []byte(sum + "  " + name + "\n")
		if bytes.Count(sums, line) != 1 || name == archiveName && sum != m.Digest {
			return out, errors.New("signed checksums disagree")
		}
	}
	if err = walkArchive(out.archive, m, nil); err != nil {
		return out, err
	}
	out.policy = policy{repository, hex.EncodeToString(key), installed, m.Commit, "archive"}
	return out, nil
}
func discover(dir string) error {
	source, err := readInstallation(dir)
	if err != nil {
		return err
	}
	key, err := hex.DecodeString(anchor)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	client := &http.Client{Transport: &http.Transport{DisableCompression: true, MaxResponseHeaderBytes: 32768, TLSHandshakeTimeout: 10 * time.Second}, CheckRedirect: assetRedirect, Timeout: 2 * time.Minute}
	defer client.CloseIdleConnections()
	b, err := acquire(ctx, client, source.Version, key)
	if err != nil {
		return err
	}
	// Publish the authorizing record last. Mixed files after a crash cannot pass signature and archive checks.
	for name, data := range map[string][]byte{"release.json": b.manifest, "release.sig": b.sig, "release.tar.gz": b.archive} {
		if err = publish(dir, name, data, 0600); err != nil {
			return err
		}
	}
	config, err := json.Marshal(b.policy)
	if err != nil {
		return err
	}
	return publish(dir, "policy.json", config, 0600)
}
