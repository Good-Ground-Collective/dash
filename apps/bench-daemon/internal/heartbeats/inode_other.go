//go:build !unix

package heartbeats

import "io/fs"

func inodeOf(fs.FileInfo) uint64 {
	return 0
}
