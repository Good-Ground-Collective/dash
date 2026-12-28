package servicerequests

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/files"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	requestSuffix = ".request.json"
	replySuffix   = ".reply.json"

	maxRequestBytes = 16 << 10
	replyMode       = 0o600

	maxSweptSessions = 1000
	maxSweptFiles    = 1000

	// foreignKind is the kind of log line about a folder that is not served.
	foreignKind = "foreign"
)

var canonicalID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

// request names one request to reply to.
type request struct {
	session string
	id      string
}

func (h *Handler) servicesDirectory(session string) string {
	return standards.ServicesDirectory(filepath.Join(h.options.Root, session))
}

// sessions are the session folders there are to look at, sorted.
func (h *Handler) sessions() []string {
	if h.options.Session != "" {
		return []string{h.options.Session}
	}
	entries, err := h.options.Mailbox.ReadDir(h.options.Root)
	if err != nil {
		h.logOnce("list", "cannot list the run's mailbox for service requests")
		return nil
	}
	sessions := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			sessions = append(sessions, entry.Name())
		}
	}
	return sessions
}

// scopedSessions are the session folders the run's scope lets be served, and
// those it does not. While the run has no session, or its scope cannot be read,
// both are empty, so that requests wait and none is refused.
func (h *Handler) scopedSessions() (served, foreign []string) {
	if h.options.Scope == nil {
		return h.sessions(), nil
	}
	scope, err := h.options.Scope()
	if err != nil {
		h.logOnce("scope", "requests for services wait, since the run's sessions cannot be read: %v", err)
		return nil, nil
	}
	if scope.Waiting() {
		return nil, nil
	}
	for _, session := range h.sessions() {
		if scope.HasStem(session) {
			served = append(served, session)
		} else {
			foreign = append(foreign, session)
		}
	}
	return served, foreign
}

// inTurn are the sessions of one look, starting after the last one looked at,
// so that every folder has its turn.
func inTurn(sessions []string, last string) []string {
	next, found := slices.BinarySearch(sessions, last)
	if found {
		next++
	}
	rotated := slices.Concat(sessions[next:], sessions[:next])
	return rotated[:min(len(rotated), maxSessionsPerLook)]
}

// noteForeign says, the first time one is found, that a folder which is not of
// the run's sessions holds a services folder. Nothing in it is listed.
func (h *Handler) noteForeign(foreign []string) {
	if h.logged[foreignKind] {
		return
	}
	for _, session := range inTurn(foreign, h.lastForeign) {
		h.lastForeign = session
		folder, err := h.options.Mailbox.OpenSubfolder(h.servicesDirectory(session))
		if err != nil {
			continue
		}
		_ = folder.Close()
		h.logOnce(foreignKind, "leaving the requests for services in a folder that is not of one of the run's sessions")
		return
	}
}

// openServices opens the session's services folder, following no link on the
// way, so that what is put in its place afterwards is never reached.
func (h *Handler) openServices(session string) (*files.Confined, bool) {
	folder, err := h.options.Mailbox.OpenSubfolder(h.servicesDirectory(session))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, false
	}
	if err != nil {
		h.logOnce("open", "ignoring a services folder that cannot be opened as a plain folder")
		return nil, false
	}
	return folder, true
}

// lookIn answers at most limit of the session's requests, and says how many it
// took.
func (h *Handler) lookIn(ctx context.Context, session string, limit int) int {
	folder, ok := h.openServices(session)
	if !ok {
		return 0
	}
	defer func() { _ = folder.Close() }()
	directory := h.servicesDirectory(session)
	entries, err := folder.ReadDir(directory)
	if err != nil {
		h.logOnce("read", "cannot list a services folder of the run")
		return 0
	}

	taken := 0
	for _, entry := range entries {
		id, isRequest := strings.CutSuffix(entry.Name(), requestSuffix)
		if !isRequest || entry.IsDir() {
			continue
		}
		if taken == limit || ctx.Err() != nil {
			break
		}
		content, claimed := claim(folder, filepath.Join(directory, entry.Name()), entry.Type())
		if !claimed {
			continue
		}
		taken++
		if canonicalID.MatchString(id) {
			h.take(ctx, request{session: session, id: id}, content)
		}
	}
	return taken
}

// claim reads a request and removes its file, so that no request is answered
// twice. A file that cannot be removed is not claimed, and only a regular file
// is opened.
func claim(folder *files.Confined, path string, kind fs.FileMode) (content []byte, claimed bool) {
	if kind.IsRegular() {
		content = read(folder, path)
	}
	return content, folder.Remove(path) == nil
}

// read answers the file's content, or nothing when it cannot be read or is too
// large.
func read(folder *files.Confined, path string) []byte {
	file, err := folder.Open(path)
	if err != nil {
		return nil
	}
	defer func() { _ = file.Close() }()

	content, err := io.ReadAll(io.NewSectionReader(file, 0, maxRequestBytes+1))
	if err != nil || len(content) > maxRequestBytes {
		return nil
	}
	return content
}

// take decodes a claimed request and answers it. Only the service it names has
// any effect; its reason is neither logged nor repeated.
func (h *Handler) take(ctx context.Context, asked request, content []byte) {
	var message standards.SandboxServiceRequestV1
	if err := json.Unmarshal(content, &message); err != nil || message.ID != asked.id {
		h.refuse(ctx, asked, invalidRequest)
		return
	}
	h.answer(ctx, asked, message.Payload.Service)
}

// reply writes the reply beside where the request was. One that cannot be
// written is dropped with its request.
func (h *Handler) reply(ctx context.Context, asked request, payload standards.SandboxServiceReplyV1Payload) {
	if ctx.Err() != nil {
		return
	}
	payload.RequestID = asked.id
	if err := h.write(asked, payload); err != nil {
		h.logOnce("write", "could not write the reply to a request for a service")
	}
}

func (h *Handler) write(asked request, payload standards.SandboxServiceReplyV1Payload) error {
	content, err := encodeReply(payload)
	if err != nil {
		return err
	}
	path, err := standards.ServiceReplyFile(filepath.Join(h.options.Root, asked.session), asked.id)
	if err != nil {
		return err
	}
	folder, ok := h.openServices(asked.session)
	if !ok {
		return fs.ErrNotExist
	}
	defer func() { _ = folder.Close() }()
	return folder.Write(path, content, replyMode)
}

// discardLeftovers removes the requests and replies found before the run's
// runner starts, up to a bound. It clears every folder of the run's own mailbox,
// whichever session it names.
func (h *Handler) discardLeftovers() {
	sessions := h.sessions()
	left := maxSweptFiles
	for _, session := range sessions[:min(len(sessions), maxSweptSessions)] {
		folder, ok := h.openServices(session)
		if !ok {
			continue
		}
		directory := h.servicesDirectory(session)
		entries, err := folder.ReadDir(directory)
		for _, entry := range entries {
			leftover := strings.HasSuffix(entry.Name(), requestSuffix) || strings.HasSuffix(entry.Name(), replySuffix)
			if err == nil && left > 0 && leftover && !entry.IsDir() && folder.Remove(filepath.Join(directory, entry.Name())) == nil {
				left--
			}
		}
		_ = folder.Close()
	}
}
