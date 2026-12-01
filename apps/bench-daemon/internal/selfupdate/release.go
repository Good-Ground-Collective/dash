package selfupdate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
)

const tagPrefix = "bench-daemon-v"

const checksumsAsset = "checksums.txt"

// ErrNoRelease means the repository has no published bench-daemon release.
var ErrNoRelease = errors.New("no bench-daemon release found")

// ErrAssetMissing means the newest release has no binary for this operating
// system and architecture, or no checksums.txt.
var ErrAssetMissing = errors.New("release has no such asset")

type releaseAsset struct {
	Name        string `json:"name"`
	DownloadURL string `json:"browser_download_url"`
}

type releaseListing struct {
	Tag        string         `json:"tag_name"`
	Draft      bool           `json:"draft"`
	Prerelease bool           `json:"prerelease"`
	Assets     []releaseAsset `json:"assets"`
}

// Release is one published bench-daemon release.
type Release struct {
	Version Version
	Tag     string
	assets  []releaseAsset
}

func (r Release) assetURL(name string) (string, error) {
	for _, asset := range r.assets {
		if asset.Name == name {
			return asset.DownloadURL, nil
		}
	}
	return "", fmt.Errorf("%w: %s in %s", ErrAssetMissing, name, r.Tag)
}

// latestRelease lists the repository's releases and returns the highest
// bench-daemon version among them. The root v* releases belong to other apps
// and are ignored, as are drafts and pre-releases.
func (u *Updater) latestRelease(ctx context.Context) (Release, error) {
	url := strings.TrimSuffix(u.APIURL, "/") + "/repos/" + u.Repo + "/releases?per_page=100"
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return Release{}, fmt.Errorf("build release list request: %w", err)
	}
	request.Header.Set("Accept", "application/vnd.github+json")

	response, err := u.client().Do(request)
	if err != nil {
		return Release{}, fmt.Errorf("list releases: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return Release{}, fmt.Errorf("list releases: GitHub answered %s", response.Status)
	}

	var listings []releaseListing
	if err := json.NewDecoder(response.Body).Decode(&listings); err != nil {
		return Release{}, fmt.Errorf("read release list: %w", err)
	}

	var latest Release
	found := false
	for _, listing := range listings {
		version, ok := ParseVersion(strings.TrimPrefix(listing.Tag, tagPrefix))
		if !strings.HasPrefix(listing.Tag, tagPrefix) || !ok || listing.Draft || listing.Prerelease {
			continue
		}
		if !found || version.Compare(latest.Version) > 0 {
			latest = Release{Version: version, Tag: listing.Tag, assets: listing.Assets}
			found = true
		}
	}
	if !found {
		return Release{}, ErrNoRelease
	}
	return latest, nil
}
