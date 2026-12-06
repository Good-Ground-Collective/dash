package dash

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"time"
)

const (
	// LegacyAPIURL is where Mission Control answered before it moved under the
	// web app's host.
	LegacyAPIURL = "https://api.dash.doublel.studio"

	// CurrentAPIURL is where Mission Control answers now.
	CurrentAPIURL = "https://dash.doublel.studio/mc"

	probeTimeout  = 5 * time.Second
	maxProbeBytes = 1 << 16
)

// IsLegacy is true when apiURL is exactly the old Mission Control origin, with
// or without a trailing slash.
func IsLegacy(apiURL string) bool {
	parsed, err := url.Parse(apiURL)
	if err != nil {
		return false
	}
	legacy, err := url.Parse(LegacyAPIURL)
	if err != nil {
		return false
	}
	return parsed.Scheme == legacy.Scheme &&
		parsed.Host == legacy.Host &&
		(parsed.Path == "" || parsed.Path == "/") &&
		parsed.RawQuery == "" && parsed.Fragment == "" && parsed.User == nil
}

// ResolveBaseURL returns CurrentAPIURL and true when apiURL is the old
// Mission Control origin and the new address answers its health check with
// Mission Control's health JSON. Before the move that path belongs to the web
// app and answers a 404 page. Any other URL, answer or failure to reach the new
// address returns apiURL and false. The probe is a plain unauthenticated GET
// that gives up after a few seconds; a nil httpClient means http.DefaultClient.
func ResolveBaseURL(ctx context.Context, httpClient *http.Client, apiURL string) (string, bool) {
	if !IsLegacy(apiURL) {
		return apiURL, false
	}
	if httpClient == nil {
		httpClient = http.DefaultClient
	}

	ctx, cancel := context.WithTimeout(ctx, probeTimeout)
	defer cancel()

	target, err := url.JoinPath(CurrentAPIURL, "healthz")
	if err != nil {
		return apiURL, false
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return apiURL, false
	}
	request.Header.Set("Accept", "application/json")

	response, err := httpClient.Do(request)
	if err != nil {
		return apiURL, false
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return apiURL, false
	}

	var health struct {
		Status string                     `json:"status"`
		Checks map[string]json.RawMessage `json:"checks"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxProbeBytes)).Decode(&health); err != nil {
		return apiURL, false
	}
	if health.Status == "" || health.Checks == nil {
		return apiURL, false
	}
	return CurrentAPIURL, true
}
