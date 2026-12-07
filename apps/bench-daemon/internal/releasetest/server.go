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
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasesignature"
)

// Repo is the repository the fake server answers for.
const Repo = "owner/repo"

// Release is one release the server lists. Binaries maps an asset name to its
// content; Checksums overrides the digest listed for an asset, and a release
// with NoChecksums lists no checksums.txt. A release with a SignWith key also
// lists checksums.txt.sig, a signature of checksums.txt under that key and
// SignatureNamespace (Namespace when empty); SignedText signs that text
// instead of checksums.txt, as when the file was altered after signing. A
// release without SignWith is unsigned. A release with SignatureText lists
// checksums.txt.sig with exactly that content instead, for a signature made
// outside the test, such as by ssh-keygen. checksums.txt starts with a header
// line naming the release's tag, as the release job writes it; ChecksumsTag
// names another tag in that header, as in a checksums.txt copied from another
// release.
type Release struct {
	Tag         string
	Draft       bool
	Prerelease  bool
	Binaries    map[string]string
	Checksums   map[string]string
	NoChecksums bool

	ChecksumsTag string

	SignWith           *Signer
	SignatureNamespace string
	SignedText         string
	SignatureText      string

	// MLDSASignature supplies a detached checksums.txt.mldsa65 asset.
	// A nil value omits the asset from the release listing.
	MLDSASignature []byte
}

// Server serves a list of releases and their assets.
type Server struct {
	*httptest.Server
}

// New starts a server that lists releases and closes with the test.
func New(t *testing.T, releases ...Release) *Server {
	return NewPaged(t, 0, releases...)
}

// NewPaged is New with the listing split into pages of perPage releases, each
// linking to the next in a Link header the way GitHub does. Zero perPage means
// one page.
func NewPaged(t *testing.T, perPage int, releases ...Release) *Server {
	t.Helper()

	if perPage <= 0 {
		perPage = max(len(releases), 1)
	}
	server := &Server{}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /repos/"+Repo+"/releases", func(w http.ResponseWriter, r *http.Request) {
		page := 1
		if raw := r.URL.Query().Get("page"); raw != "" {
			if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
				page = parsed
			}
		}
		start := min((page-1)*perPage, len(releases))
		end := min(start+perPage, len(releases))
		if end < len(releases) {
			w.Header().Set("Link", fmt.Sprintf(`<%s/repos/%s/releases?per_page=100&page=%d>; rel="next"`, server.URL, Repo, page+1))
		}

		listing := make([]map[string]any, 0, end-start)
		for _, release := range releases[start:end] {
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
			if name == releasesignature.MLDSA65Asset && release.MLDSASignature != nil {
				_, _ = w.Write(release.MLDSASignature)
				return
			}
			if name == "checksums.txt.sig" && signed(release) {
				_, _ = w.Write([]byte(signature(release)))
				return
			}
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
	if signed(release) {
		assets = append(assets, s.asset(release.Tag, "checksums.txt.sig"))
	}
	if release.MLDSASignature != nil {
		assets = append(assets, s.asset(release.Tag, releasesignature.MLDSA65Asset))
	}
	return assets
}

func (s *Server) asset(tag, name string) map[string]string {
	return map[string]string{"name": name, "browser_download_url": s.URL + "/download/" + tag + "/" + name}
}

// ChecksumsText is the checksums.txt the server serves for release, so a test
// can sign it outside the server.
func ChecksumsText(release Release) string {
	return checksums(release)
}

func checksums(release Release) string {
	var text strings.Builder
	tag := release.ChecksumsTag
	if tag == "" {
		tag = release.Tag
	}
	_, _ = fmt.Fprintf(&text, "# %s\n", tag)
	names := make([]string, 0, len(release.Binaries))
	for name := range release.Binaries {
		names = append(names, name)
	}
	slices.Sort(names)
	for _, name := range names {
		content := release.Binaries[name]
		digest := sha256.Sum256([]byte(content))
		listed := hex.EncodeToString(digest[:])
		if override, ok := release.Checksums[name]; ok {
			listed = override
		}
		_, _ = fmt.Fprintf(&text, "%s  %s\n", listed, name)
	}
	return text.String()
}

func signed(release Release) bool {
	return release.SignWith != nil || release.SignatureText != ""
}

func signature(release Release) string {
	if release.SignatureText != "" {
		return release.SignatureText
	}
	namespace := release.SignatureNamespace
	if namespace == "" {
		namespace = Namespace
	}
	text := release.SignedText
	if text == "" {
		text = checksums(release)
	}
	return release.SignWith.Sign(namespace, []byte(text))
}
