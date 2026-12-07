package selfupdate

import _ "embed"

// DefaultRepo is the repository that publishes the daemon's releases.
const DefaultRepo = "Good-Ground-Collective/dash"

// DefaultAPIURL is GitHub's API.
const DefaultAPIURL = "https://api.github.com"

//go:embed release-signing-key.pub
var pinnedKey string

// A production bridge will embed its independently authenticated, raw ML-DSA-65
// public key here. The current release has only the SSH trust anchor. Tests
// build a candidate with a disposable second anchor in a Go source overlay.
var pinnedMLDSA65Key []byte
