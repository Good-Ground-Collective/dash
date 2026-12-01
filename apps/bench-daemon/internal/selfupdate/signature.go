package selfupdate

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/sha512"
	_ "embed"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"strings"
)

// SignatureNamespace is the SSHSIG namespace the release job signs
// checksums.txt under, so a signature made for another purpose with the same
// key is not accepted as a release signature.
const SignatureNamespace = "bench-daemon-release"

const (
	signatureAsset = "checksums.txt.sig"
	keyType        = "ssh-ed25519"
	sshsigMagic    = "SSHSIG"
	sshsigVersion  = 1
	armorBegin     = "-----BEGIN SSH SIGNATURE-----"
	armorEnd       = "-----END SSH SIGNATURE-----"
)

// ErrBadSignature means checksums.txt has no signature, or one that does not
// verify against the pinned release signing key.
var ErrBadSignature = errors.New("bad release signature")

// pinnedKey is the release signing public key in OpenSSH one-line format. It
// is the single copy on the Go side; install.sh carries the same line.
//
//go:embed release-signing-key.pub
var pinnedKey string

// PinnedKey returns the release signing public key the daemon trusts.
func PinnedKey() string {
	return strings.TrimSpace(pinnedKey)
}

// sshReader reads SSH wire-format values from a blob and remembers the first
// failure.
type sshReader struct {
	data []byte
	err  error
}

func (r *sshReader) uint32() uint32 {
	if r.err != nil || len(r.data) < 4 {
		r.err = errors.New("truncated")
		return 0
	}
	value := binary.BigEndian.Uint32(r.data)
	r.data = r.data[4:]
	return value
}

func (r *sshReader) string() []byte {
	length := r.uint32()
	if r.err != nil || uint64(length) > uint64(len(r.data)) {
		r.err = errors.New("truncated")
		return nil
	}
	value := r.data[:length]
	r.data = r.data[length:]
	return value
}

func appendString(buf, value []byte) []byte {
	buf = binary.BigEndian.AppendUint32(buf, uint32(len(value)))
	return append(buf, value...)
}

// parsePublicKeyBlob returns the ed25519 key in an SSH public key blob.
func parsePublicKeyBlob(blob []byte) (ed25519.PublicKey, error) {
	reader := &sshReader{data: blob}
	kind := reader.string()
	key := reader.string()
	if reader.err != nil || len(reader.data) != 0 {
		return nil, errors.New("malformed public key")
	}
	if string(kind) != keyType || len(key) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("public key is not an %s key", keyType)
	}
	return ed25519.PublicKey(key), nil
}

// ParsePublicKey reads an OpenSSH one-line ed25519 public key, such as
// "ssh-ed25519 AAAA... comment".
func ParsePublicKey(line string) (ed25519.PublicKey, error) {
	fields := strings.Fields(line)
	if len(fields) < 2 || fields[0] != keyType {
		return nil, fmt.Errorf("signing key is not an %s public key line", keyType)
	}
	blob, err := base64.StdEncoding.DecodeString(fields[1])
	if err != nil {
		return nil, fmt.Errorf("signing key is not base64: %w", err)
	}
	return parsePublicKeyBlob(blob)
}

// verifySignature checks that armored is an OpenSSH SSHSIG signature of
// message, made in SignatureNamespace by the key trustedLine names.
func verifySignature(trustedLine string, message, armored []byte) error {
	trusted, err := ParsePublicKey(trustedLine)
	if err != nil {
		return fmt.Errorf("%w: pinned key unusable: %w", ErrBadSignature, err)
	}
	if err := checkSignature(trusted, message, armored); err != nil {
		return fmt.Errorf("%w: %w", ErrBadSignature, err)
	}
	return nil
}

func checkSignature(trusted ed25519.PublicKey, message, armored []byte) error {
	text := strings.TrimSpace(string(armored))
	body, found := strings.CutPrefix(text, armorBegin)
	if !found {
		return errors.New("not an SSH signature")
	}
	body, found = strings.CutSuffix(body, armorEnd)
	if !found {
		return errors.New("not an SSH signature")
	}
	blob, err := base64.StdEncoding.DecodeString(strings.Join(strings.Fields(body), ""))
	if err != nil {
		return fmt.Errorf("signature is not base64: %w", err)
	}

	rest, found := bytes.CutPrefix(blob, []byte(sshsigMagic))
	if !found {
		return errors.New("signature has no SSHSIG header")
	}
	reader := &sshReader{data: rest}
	version := reader.uint32()
	publicKey := reader.string()
	namespace := reader.string()
	reserved := reader.string()
	hashName := reader.string()
	signature := reader.string()
	if reader.err != nil || len(reader.data) != 0 {
		return errors.New("malformed signature")
	}
	if version != sshsigVersion {
		return fmt.Errorf("unsupported signature version %d", version)
	}

	signer, err := parsePublicKeyBlob(publicKey)
	if err != nil {
		return err
	}
	if !signer.Equal(trusted) {
		return errors.New("signed by a key other than the pinned one")
	}
	if string(namespace) != SignatureNamespace {
		return fmt.Errorf("signed for namespace %q, want %q", namespace, SignatureNamespace)
	}

	var digest []byte
	switch string(hashName) {
	case "sha512":
		sum := sha512.Sum512(message)
		digest = sum[:]
	case "sha256":
		sum := sha256.Sum256(message)
		digest = sum[:]
	default:
		return fmt.Errorf("unsupported hash %q", hashName)
	}

	inner := &sshReader{data: signature}
	kind := inner.string()
	raw := inner.string()
	if inner.err != nil || len(inner.data) != 0 || string(kind) != keyType {
		return fmt.Errorf("signature is not an %s signature", keyType)
	}

	signed := []byte(sshsigMagic)
	signed = appendString(signed, namespace)
	signed = appendString(signed, reserved)
	signed = appendString(signed, hashName)
	signed = appendString(signed, digest)
	if !ed25519.Verify(trusted, signed, raw) {
		return errors.New("signature does not match checksums.txt")
	}
	return nil
}
