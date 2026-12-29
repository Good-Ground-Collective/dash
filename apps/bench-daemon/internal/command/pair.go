package command

import (
	"context"
	"errors"
	"fmt"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/pairing"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/settings"
)

// ErrNoAPIURL means pair was not told where Dash is and no earlier pairing remembers it.
var ErrNoAPIURL = errors.New("say where Dash is with --api-url")

// Pair runs the device-code flow against the Dash at apiURL, keeps the key it
// receives in the key store, and remembers the API URL and bench id in the
// config file. An empty apiURL reuses the one from an earlier pairing. Pairing
// a bench that is already paired replaces its key.
//
// It writes and deletes a test item in the key store first, so a person never
// approves a code whose key would have nowhere to go. The key store is the
// system keychain, or on a headless Linux machine systemd-creds, or the key
// file when a headless macOS service is installed.
//
// The person's own choices in the config file are kept. A file too damaged to
// read has none to keep, and saving replaces it.
func (d *Daemon) Pair(ctx context.Context, apiURL string) error {
	if d.HeadlessKeys != nil && d.HeadlessService != nil && d.HeadlessService.Installed() {
		d.HeadlessKeys.PreferFile()
	}
	if err := d.probeKeys(ctx); err != nil {
		return err
	}

	apiURL, err := d.resolveAPIURL(ctx, apiURL)
	if err != nil {
		return err
	}
	client, err := pairing.New(pairing.Options{BaseURL: apiURL, HTTPClient: d.HTTPClient, Wait: d.WaitBetweenPolls})
	if err != nil {
		return err
	}

	code, err := client.RequestCode(ctx)
	if err != nil {
		return err
	}
	d.say("Open %s", code.Link())
	d.say("Code: %s", code.DisplayCode())
	d.say("Waiting for you to approve it in Dash...")

	paired, err := client.CollectKey(ctx, code)
	if err != nil {
		return err
	}
	if err := d.Keys.SaveKey(ctx, paired.APIKey); err != nil {
		return fmt.Errorf("%w; run pair again to get a new key", err)
	}
	autoUpdate, _ := d.Settings.AutoUpdate()
	caps, _ := d.Settings.SandboxCaps()
	disk, _ := d.Settings.SandboxDisk()
	saved := settings.Settings{APIURL: apiURL, BenchID: paired.BenchID, AutoUpdate: autoUpdate, SandboxCaps: caps, SandboxDisk: disk}
	if err := d.Settings.Save(saved); err != nil {
		return err
	}

	d.say("Approved as bench %q.", paired.BenchID)
	if paired.Rotated {
		d.say("This bench was already paired, so its earlier key no longer works.")
	}
	d.say("The key is %s.", d.Keys.Location())
	return nil
}

func (d *Daemon) probeKeys(ctx context.Context) error {
	if err := d.Keys.SaveProbe(ctx); err != nil {
		return fmt.Errorf("pairing stopped before asking Dash for a code; the key store refused a test write: %w", err)
	}
	if err := d.Keys.DeleteProbe(ctx); err != nil {
		return fmt.Errorf("pairing stopped before asking Dash for a code; the key store refused to delete its test item: %w", err)
	}
	return nil
}

// resolveAPIURL is where to pair: the address given, or the one from an
// earlier pairing. The old Mission Control address is replaced by the new one
// once the new one answers.
func (d *Daemon) resolveAPIURL(ctx context.Context, given string) (string, error) {
	apiURL := given
	if apiURL == "" {
		earlier, err := d.Settings.Load()
		if errors.Is(err, settings.ErrNotConfigured) {
			return "", ErrNoAPIURL
		}
		if err != nil {
			return "", err
		}
		apiURL = earlier.APIURL
	}
	resolved, _ := dash.ResolveBaseURL(ctx, d.HTTPClient, apiURL)
	return resolved, nil
}
