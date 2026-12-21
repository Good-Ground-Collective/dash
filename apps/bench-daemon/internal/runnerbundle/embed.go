//go:build runnerbundle

package runnerbundle

import _ "embed"

//go:embed runner.mjs
var embedded []byte

func embeddedRunner() []byte {
	return embedded
}
