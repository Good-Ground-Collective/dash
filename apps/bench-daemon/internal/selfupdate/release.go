package selfupdate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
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

// maxReleasePages bounds how many pages of releases latestRelease reads.
const maxReleasePages = 5

var nextPage = regexp.MustCompile(`<([^>]+)>\s*;\s*rel="next"`)

// latestRelease lists the repository's releases and returns the highest
// bench-daemon version among them. The root v* releases belong to other apps
// and are ignored, as are drafts and pre-releases. GitHub lists newest first,
// so it follows the Link header's next page only until a page has a
// bench-daemon release, and gives up after maxReleasePages.
func (u *Updater) latestRelease(ctx context.Context) (Release, error) {
	url := strings.TrimSuffix(u.APIURL, "/") + "/repos/" + u.Repo + "/releases?per_page=100"
	for range maxReleasePages {
		listings, next, err := u.releasePage(ctx, url)
		if err != nil {
			return Release{}, err
		}
		if latest, found := highestBenchDaemon(listings); found {
			return latest, nil
		}
		if next == "" {
			break
		}
		url = next
	}
	return Release{}, ErrNoRelease
}

func (u *Updater) releasePage(ctx context.Context, url string) ([]releaseListing, string, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, "", fmt.Errorf("build release list request: %w", err)
	}
	request.Header.Set("Accept", "application/vnd.github+json")

	response, err := u.client().Do(request)
	if err != nil {
		return nil, "", fmt.Errorf("list releases: %w", err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("list releases: GitHub answered %s", response.Status)
	}

	var listings []releaseListing
	if err := json.NewDecoder(response.Body).Decode(&listings); err != nil {
		return nil, "", fmt.Errorf("read release list: %w", err)
	}

	var next string
	if match := nextPage.FindStringSubmatch(response.Header.Get("Link")); match != nil {
		next = match[1]
	}
	return listings, next, nil
}

func highestBenchDaemon(listings []releaseListing) (Release, bool) {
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
	return latest, found
}
