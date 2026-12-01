package releasetest

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha512"
	"encoding/base64"
	"encoding/binary"
	"fmt"
)

// Namespace is the SSHSIG namespace the daemon accepts for release
// signatures.
const Namespace = "bench-daemon-release"

// Signer is a throwaway ed25519 key that signs the way `ssh-keygen -Y sign`
// does.
type Signer struct {
	private ed25519.PrivateKey
	public  ed25519.PublicKey
}

// NewSigner generates a throwaway key.
func NewSigner() (*Signer, error) {
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, fmt.Errorf("generate key: %w", err)
	}
	return &Signer{private: private, public: public}, nil
}

func wireString(buf, value []byte) []byte {
	buf = binary.BigEndian.AppendUint32(buf, uint32(len(value)))
	return append(buf, value...)
}

func (s *Signer) publicBlob() []byte {
	blob := wireString(nil, []byte("ssh-ed25519"))
	return wireString(blob, s.public)
}

// PublicKeyLine is the key in OpenSSH one-line format, as pinned in the
// daemon.
func (s *Signer) PublicKeyLine() string {
	return "ssh-ed25519 " + base64.StdEncoding.EncodeToString(s.publicBlob()) + " test"
}

// Sign returns the armored SSHSIG signature of message in namespace.
func (s *Signer) Sign(namespace string, message []byte) string {
	digest := sha512.Sum512(message)
	signed := []byte("SSHSIG")
	signed = wireString(signed, []byte(namespace))
	signed = wireString(signed, nil)
	signed = wireString(signed, []byte("sha512"))
	signed = wireString(signed, digest[:])

	inner := wireString(nil, []byte("ssh-ed25519"))
	inner = wireString(inner, ed25519.Sign(s.private, signed))

	blob := []byte("SSHSIG")
	blob = binary.BigEndian.AppendUint32(blob, 1)
	blob = wireString(blob, s.publicBlob())
	blob = wireString(blob, []byte(namespace))
	blob = wireString(blob, nil)
	blob = wireString(blob, []byte("sha512"))
	blob = wireString(blob, inner)

	encoded := base64.StdEncoding.EncodeToString(blob)
	armored := "-----BEGIN SSH SIGNATURE-----\n"
	for len(encoded) > 70 {
		armored += encoded[:70] + "\n"
		encoded = encoded[70:]
	}
	return armored + encoded + "\n-----END SSH SIGNATURE-----\n"
}
