// Package messageid makes the ids the daemon puts on the messages it sends.
package messageid

import (
	"crypto/rand"
	"fmt"
)

// New makes a message id: a random version 4 UUID, unique per message.
func New() string {
	var id [16]byte
	_, _ = rand.Read(id[:])
	id[6] = id[6]&0x0f | 0x40
	id[8] = id[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", id[0:4], id[4:6], id[6:8], id[8:10], id[10:])
}
