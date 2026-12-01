// Package releasetest is a fake GitHub release server for tests of the
// daemon's self-update.
package releasetest

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

// Repo is the repository the fake server answers for.
const Repo = "owner/repo"

// Release is one release the server lists. Binaries maps an asset name to its
// content; Checksums overrides the digest listed for an asset, and a release
// with NoChecksums lists no checksums.txt.
type Release struct {
	Tag         string
	Draft       bool
	Prerelease  bool
	Binaries    map[string]string
	Checksums   map[string]string
	NoChecksums bool
}

// Server serves a list of releases and their assets.
type Server struct {
	*httptest.Server
	Requests []string
}

// New starts a server that lists releases and closes with the test.
func New(t *testing.T, releases ...Release) *Server {
	t.Helper()

	server := &Server{}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /repos/"+Repo+"/releases", func(w http.ResponseWriter, _ *http.Request) {
		listing := make([]map[string]any, 0, len(releases))
		for _, release := range releases {
			listing = append(listing, map[string]any{
				"tag_name":   release.Tag,
				"draft":      release.Draft,
				"prerelease": release.Prerelease,
				"assets":     server.assets(release),
			})
		}
		_ = json.NewEncoder(w).Encode(listing)
	})
	mux.HandleFunc("GET /download/{tag}/{name}", func(w http.ResponseWriter, r *http.Request) {
		for _, release := range releases {
			if release.Tag != r.PathValue("tag") {
				continue
			}
			name := r.PathValue("name")
			if name == "checksums.txt" {
				_, _ = w.Write([]byte(checksums(release)))
				return
			}
			if content, ok := release.Binaries[name]; ok {
				_, _ = w.Write([]byte(content))
				return
			}
		}
		http.NotFound(w, r)
	})

	server.Server = httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server
}

func (s *Server) assets(release Release) []map[string]string {
	var assets []map[string]string
	for name := range release.Binaries {
		assets = append(assets, s.asset(release.Tag, name))
	}
	if !release.NoChecksums {
		assets = append(assets, s.asset(release.Tag, "checksums.txt"))
	}
	return assets
}

func (s *Server) asset(tag, name string) map[string]string {
	return map[string]string{"name": name, "browser_download_url": s.URL + "/download/" + tag + "/" + name}
}

func checksums(release Release) string {
	var text string
	for name, content := range release.Binaries {
		digest := sha256.Sum256([]byte(content))
		listed := hex.EncodeToString(digest[:])
		if override, ok := release.Checksums[name]; ok {
			listed = override
		}
		text += fmt.Sprintf("%s  %s\n", listed, name)
	}
	return text
}
