package selfupdate

import _ "embed"

// DefaultRepo is the repository that publishes the daemon's releases.
const DefaultRepo = "Good-Ground-Collective/dash"

// DefaultAPIURL is GitHub's API.
const DefaultAPIURL = "https://api.github.com"

//go:embed release-signing-key.pub
var pinnedKey string

// pinnedMLDSA65Key is the raw, independently authenticated ML-DSA-65 key
// required alongside the SSH key. A nil value selects SSH-only verification.
var pinnedMLDSA65Key []byte
