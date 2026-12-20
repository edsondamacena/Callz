package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

// webVersion identifies the embedded web app: a hash of every file in it.
// Pages carry it in <meta name="oc-version">, and /api/version reports the
// running one, so open pages (browser and apps) notice an update and reload.
func webVersion(sub fs.FS) string {
	var names []string
	_ = fs.WalkDir(sub, ".", func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			names = append(names, p)
		}
		return nil
	})
	sort.Strings(names)
	h := sha256.New()
	for _, n := range names {
		b, err := fs.ReadFile(sub, n)
		if err != nil {
			continue
		}
		sum := sha256.Sum256(b)
		h.Write([]byte(n))
		h.Write(sum[:])
	}
	return hex.EncodeToString(h.Sum(nil))[:12]
}

// nativeVersions reads versions.json from the downloads folder: the newest
// desktop and Android builds published there. Written by deploy/publish-apps.sh.
type nativeVersions struct {
	mu    sync.Mutex
	path  string
	mtime time.Time
	data  json.RawMessage
}

func (n *nativeVersions) get() json.RawMessage {
	if n.path == "" {
		return json.RawMessage("{}")
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	st, err := os.Stat(n.path)
	if err != nil {
		return json.RawMessage("{}")
	}
	if !st.ModTime().Equal(n.mtime) {
		b, err := os.ReadFile(n.path)
		if err != nil || !json.Valid(b) || len(b) > 64<<10 {
			return json.RawMessage("{}")
		}
		n.data, n.mtime = b, st.ModTime()
	}
	return n.data
}

func (a *App) versionHandler(web string) http.HandlerFunc {
	nv := &nativeVersions{}
	if a.cfg.DownloadsDir != "" {
		nv.path = filepath.Join(a.cfg.DownloadsDir, "versions.json")
	}
	return func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"web": web, "apps": nv.get()})
	}
}
