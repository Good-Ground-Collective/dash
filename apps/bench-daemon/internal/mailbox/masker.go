package mailbox

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"slices"
	"sync"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const maskedMode = 0o600

var (
	// errMaskFailed means a file could not be masked, so it must not be sent yet.
	errMaskFailed = errors.New("could not mask the file")

	// errContentLeft means a file was masked and may be sent, though content it
	// no longer names is still on disk.
	errContentLeft = errors.New("could not remove the unmasked content")
)

// Masker keeps the credentials agent runs were given out of what this daemon
// forwards. It rewrites the mailbox files themselves, so a file it has already
// rewritten goes out masked whoever sends it later, this daemon after a restart
// or the hooks' relay. It remembers every value for as long as it lives, since a
// file may wait long after its run has ended, but only in memory: after a
// restart, heartbeat lines, which are masked only as they are sent, and mailbox
// files not rewritten before the daemon stopped go out unmasked. What the hooks'
// relay sends never passes through a Masker. The zero value and nil mask
// nothing.
type Masker struct {
	mu       sync.Mutex
	secrets  []string
	replacer redact.Replacer
}

// Protect adds secrets to the values that are masked from now on, and answers
// the Replacer that masks every value protected so far. A nil Masker remembers
// nothing, so it answers a Replacer that masks secrets alone.
func (m *Masker) Protect(secrets []string) redact.Replacer {
	if m == nil {
		return redact.New(secrets)
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, secret := range secrets {
		if !slices.Contains(m.secrets, secret) {
			m.secrets = append(m.secrets, secret)
		}
	}
	m.replacer = redact.New(m.secrets)
	return m.replacer
}

// Envelopes answers the envelopes with the protected values masked.
func (m *Masker) Envelopes(envelopes []json.RawMessage) ([]json.RawMessage, error) {
	if m == nil {
		return envelopes, nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	masked := make([]json.RawMessage, len(envelopes))
	for i, envelope := range envelopes {
		redacted, _, err := m.replacer.RedactJSON(envelope)
		if err != nil {
			return nil, err
		}
		masked[i] = redacted
	}
	return masked, nil
}

// MaskWaiting masks every envelope waiting in the outboxes under root, and the
// content they name.
func (m *Masker) MaskWaiting(root string) error {
	return m.MaskWaitingIn(nil, root)
}

// MaskWaitingIn is MaskWaiting of a task run's root, read and written through
// in. A nil in is MaskWaiting.
func (m *Masker) MaskWaitingIn(in files.FS, root string) error {
	if m == nil {
		return nil
	}
	paths, _, err := (&Forwarder{Root: root, Files: in}).outboxFiles(nil)
	if err != nil {
		return err
	}

	var failed []error
	for _, path := range paths {
		if _, err := m.read(files.Or(in), path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			failed = append(failed, err)
		}
	}
	return errors.Join(failed...)
}

// read answers the outbox file's content, first masking the file and the
// artifact content it names. With nothing to mask the file is not looked into,
// and one that is not JSON is answered as it is, for the Forwarder to set aside.
// Beside fs errors from reading the file itself, it fails with errMaskFailed,
// answering nothing, or with errContentLeft, still answering the masked file.
func (m *Masker) read(in files.FS, path string) ([]byte, error) {
	if m == nil {
		return in.ReadFile(path)
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	raw, err := in.ReadFile(path)
	if err != nil || len(m.secrets) == 0 || !json.Valid(raw) {
		return raw, err
	}

	masked, replaced, err := m.rewrite(in, path, raw)
	if err != nil {
		return nil, fmt.Errorf("%w %s: %w", errMaskFailed, path, err)
	}
	if err := removeUnnamed(in, sessionOf(path), replaced); err != nil {
		return masked, fmt.Errorf("%w of %s: %w", errContentLeft, path, err)
	}
	return masked, nil
}

// rewrite masks the outbox file holding raw and the content it names, and
// answers what the file holds now. replaced lists the content hashes it no
// longer names.
func (m *Masker) rewrite(in files.FS, path string, raw []byte) (masked []byte, replaced []string, err error) {
	masked, changed, err := m.replacer.RedactJSON(raw)
	if err != nil {
		return nil, nil, err
	}
	masked, replaced, err = m.maskContent(in, sessionOf(path), masked)
	if err != nil {
		return nil, nil, err
	}
	if !changed && len(replaced) == 0 {
		return raw, nil, nil
	}

	if err := in.Write(path, masked, maskedMode); err != nil {
		return nil, nil, err
	}
	return masked, replaced, nil
}

// maskContent masks the content an agent.artifact names. Content is named by
// its hash, so masked content is a new file, and the envelope is answered
// naming it. replaced lists the hashes it no longer names.
func (m *Masker) maskContent(in files.FS, session string, envelope []byte) (masked []byte, replaced []string, err error) {
	artifact, isArtifact := readArtifact(envelope)
	if !isArtifact {
		return envelope, nil, nil
	}

	renamed := map[string]maskedContent{}
	for _, ref := range artifact.contents {
		content, found, err := m.maskContentFile(in, session, ref.sha256)
		if err != nil {
			return nil, nil, err
		}
		if found {
			renamed[ref.sha256] = content
			replaced = append(replaced, ref.sha256)
		}
	}
	if len(renamed) == 0 {
		return envelope, nil, nil
	}

	masked, err = renameContent(envelope, renamed)
	return masked, replaced, err
}

// maskedContent names a content file written in place of one that held a
// protected value.
type maskedContent struct {
	sha256 string
	bytes  int
}

// maskContentFile writes a masked copy of the content with this hash, and is
// false when there is nothing to mask. Content that is missing or too large is
// never sent, so it is left for the Forwarder to refuse.
func (m *Masker) maskContentFile(in files.FS, session, hash string) (maskedContent, bool, error) {
	file, err := standards.ArtifactContentFile(session, hash)
	if err != nil {
		return maskedContent{}, false, nil
	}
	info, err := in.Stat(file)
	if _, host := in.(files.Host); !host && ((err != nil && !errors.Is(err, fs.ErrNotExist)) || (err == nil && !info.Mode().IsRegular())) {
		return maskedContent{}, false, nil
	}
	if errors.Is(err, fs.ErrNotExist) || (err == nil && info.Size() > maxContentBytes) {
		return maskedContent{}, false, nil
	}
	if err != nil {
		return maskedContent{}, false, fmt.Errorf("check the content file %s: %w", file, err)
	}

	content, err := in.ReadFile(file)
	if err != nil {
		return maskedContent{}, false, fmt.Errorf("read the content file %s: %w", file, err)
	}
	redacted := []byte(m.replacer.RedactTruncated(string(content)))
	if bytes.Equal(redacted, content) {
		return maskedContent{}, false, nil
	}

	digest := sha256.Sum256(redacted)
	written := maskedContent{sha256: hex.EncodeToString(digest[:]), bytes: len(redacted)}
	target, err := standards.ArtifactContentFile(session, written.sha256)
	if err != nil {
		return maskedContent{}, false, fmt.Errorf("name the masked content: %w", err)
	}
	if err := in.Write(target, redacted, maskedMode); err != nil {
		return maskedContent{}, false, fmt.Errorf("mask the content file %s: %w", file, err)
	}
	return written, true, nil
}

// renameContent answers the agent.artifact envelope with each renamed content's
// hash and size in place of the old ones.
func renameContent(envelope []byte, renamed map[string]maskedContent) ([]byte, error) {
	decoder := json.NewDecoder(bytes.NewReader(envelope))
	decoder.UseNumber()
	var document map[string]any
	if err := decoder.Decode(&document); err != nil {
		return nil, fmt.Errorf("read the artifact to mask: %w", err)
	}

	payload, _ := document["payload"].(map[string]any)
	variants, _ := payload["variants"].([]any)
	for _, variant := range variants {
		fields, _ := variant.(map[string]any)
		content, _ := fields["content"].(map[string]any)
		hash, _ := content["sha256"].(string)
		if written, ok := renamed[hash]; ok {
			content["sha256"], content["bytes"] = written.sha256, written.bytes
		}
	}

	encoded, err := json.Marshal(document)
	if err != nil {
		return nil, fmt.Errorf("write the masked artifact: %w", err)
	}
	return encoded, nil
}

// removeUnnamed deletes the content files no envelope in the session's outbox
// names any more.
func removeUnnamed(in files.FS, session string, hashes []string) error {
	if len(hashes) == 0 {
		return nil
	}
	named, err := namedContent(in, session)
	if err != nil {
		return fmt.Errorf("find the content still named: %w", err)
	}

	for _, hash := range hashes {
		if _, needed := named[hash]; needed {
			continue
		}
		file, err := standards.ArtifactContentFile(session, hash)
		if err != nil {
			continue
		}
		if err := in.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("delete %s: %w", file, err)
		}
	}
	return nil
}
