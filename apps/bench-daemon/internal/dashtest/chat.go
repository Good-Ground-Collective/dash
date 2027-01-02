package dashtest

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// chatRecord is what the fake Dash holds of one chat's conversation.
type chatRecord struct {
	messages []*fakeMessage
	ownerAsks
	stored     []StoredLine
	deltas     []string
	images     map[string]fakeImage
	options    []dash.SessionOptions
	acked      []string
	nextNumber int
	// model and effort are what the owner chose for the chat, nil for the
	// default.
	model, effort *string
}

type fakeMessage struct {
	id       string
	seq      int
	text     string
	imageIDs []string
	sendNow  bool
	settings dash.ChatSettings
	acked    bool
}

type fakeImage struct {
	mediaType string
	data      []byte
}

// StoredLine is a transcript line the fake Dash accepted, as the bench numbered
// it, with the claim it came under.
type StoredLine struct {
	ClaimID string
	dash.TranscriptEntry
}

func (c *chatRecord) hasPending() bool {
	return slices.ContainsFunc(c.messages, func(message *fakeMessage) bool { return !message.acked })
}

// SendChatMessage is the owner writing to a chat, with the images they
// uploaded by id, and answers the message's id. A resumable chat is offered
// again, as Dash does.
func (s *Server) SendChatMessage(taskID, text string, imageIDs ...string) string {
	return s.addChatMessage(taskID, fakeMessage{text: text, imageIDs: slices.Clone(imageIDs)})
}

// InterruptChat is the owner asking a chat to stop what it is doing, which Dash
// tells the bench once.
func (s *Server) InterruptChat(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	if task := s.tasks.find(taskID); task != nil {
		task.chat.interrupt = true
	}
}

// UploadChatImage is the owner attaching an image to a chat, and answers the
// image's id, its sha256.
func (s *Server) UploadChatImage(taskID, mediaType string, data []byte) string {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(taskID)
	if task == nil {
		return ""
	}
	sum := sha256.Sum256(data)
	id := hex.EncodeToString(sum[:])
	if task.chat.images == nil {
		task.chat.images = map[string]fakeImage{}
	}
	task.chat.images[id] = fakeImage{mediaType: mediaType, data: data}
	return id
}

// AckedChatMessages are the ids of the messages the bench acknowledged, in
// order.
func (s *Server) AckedChatMessages(taskID string) []string {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	if task := s.tasks.find(taskID); task != nil {
		return slices.Clone(task.chat.acked)
	}
	return nil
}

// ChatTranscript is the lines the bench stored for the chat, in the order they
// were accepted. A line sent again under the same claim and number is kept
// once.
func (s *Server) ChatTranscript(taskID string) []StoredLine {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	if task := s.tasks.find(taskID); task != nil {
		return slices.Clone(task.chat.stored)
	}
	return nil
}

// ChatDeltas are the texts the bench streamed for the chat, in order.
func (s *Server) ChatDeltas(taskID string) []string {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	if task := s.tasks.find(taskID); task != nil {
		return slices.Clone(task.chat.deltas)
	}
	return nil
}

// HideOpenChats makes the offers leave out the list of open chats while on, as
// a Dash that predates it does.
func (s *Server) HideOpenChats(on bool) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	s.tasks.hideChats = on
}

// openChats lists the chats that have not ended, whichever state they are in. A
// mission whose lease ran out has not ended, since Mission Control queues it
// again.
func (t *taskStore) openChats() []dash.OpenChat {
	chats := []dash.OpenChat{}
	for _, task := range t.tasks {
		if task.kind != "chat" {
			continue
		}
		switch task.state {
		case taskQueued:
			chats = append(chats, dash.OpenChat{TaskID: task.id, State: "queued"})
		case taskClaimed:
			chats = append(chats, dash.OpenChat{TaskID: task.id, State: "running"})
		case taskResumable:
			chats = append(chats, dash.OpenChat{TaskID: task.id, State: "resumable"})
		case taskLeaseExpired:
			if task.mission != nil {
				chats = append(chats, dash.OpenChat{TaskID: task.id, State: "queued"})
			}
		}
	}
	return chats
}

// heldChat answers the chat the claim holds, or writes the refusal Dash gives
// and answers nil. The caller holds the lock.
func (s *Server) heldChat(w http.ResponseWriter, taskID, claimID string) *fakeTask {
	task := s.tasks.find(taskID)
	if task == nil {
		w.WriteHeader(http.StatusNotFound)
		return nil
	}
	if task.state != taskClaimed || task.claimID != claimID {
		writeTaskRefusal(w, "TASK_LEASE_LOST")
		return nil
	}
	if task.kind != "chat" {
		writeTaskRefusal(w, "TASK_NOT_CHAT")
		return nil
	}
	return task
}

func (s *Server) handleChatMessages(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.heldChat(w, r.PathValue("taskID"), r.URL.Query().Get("claimId"))
	if task == nil {
		return
	}
	answer := dash.ChatMessages{Messages: []dash.ChatMessage{}, Interrupt: task.chat.interrupt, Control: task.chat.control}
	task.chat.ownerAsks = ownerAsks{}
	urgentOnly := s.tasks.urgentOnly(r.URL.Query())
	for _, message := range task.chat.messages {
		if !message.acked && (message.sendNow || !urgentOnly) {
			answer.Messages = append(answer.Messages, dash.ChatMessage{
				ID: message.id, Seq: message.seq, Text: message.text, ImageIDs: cloneStrings(message.imageIDs), SendNow: message.sendNow,
				Settings: s.tasks.messageSettings(message),
			})
		}
	}
	writeJSON(w, answer)
}

func (s *Server) handleChatAck(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	var body struct {
		ClaimID    string   `json:"claimId"`
		MessageIDs []string `json:"messageIds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.MessageIDs) == 0 {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.heldChat(w, r.PathValue("taskID"), body.ClaimID)
	if task == nil {
		return
	}
	for _, message := range task.chat.messages {
		if slices.Contains(body.MessageIDs, message.id) && !message.acked {
			message.acked = true
			task.chat.acked = append(task.chat.acked, message.id)
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleChatTranscript(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	var body struct {
		ClaimID string                 `json:"claimId"`
		Entries []dash.TranscriptEntry `json:"entries"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body.Entries) == 0 || len(body.Entries) > 100 {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	for _, entry := range body.Entries {
		if entry.Seq < 1 || (entry.Role != "agent" && entry.Role != "tool") || (entry.Role == "tool" && entry.ToolName == "") {
			w.WriteHeader(http.StatusUnprocessableEntity)
			return
		}
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.heldChat(w, r.PathValue("taskID"), body.ClaimID)
	if task == nil {
		return
	}
	for _, entry := range body.Entries {
		held := slices.ContainsFunc(task.chat.stored, func(line StoredLine) bool {
			return line.ClaimID == body.ClaimID && line.Seq == entry.Seq
		})
		if !held {
			task.chat.stored = append(task.chat.stored, StoredLine{ClaimID: body.ClaimID, TranscriptEntry: entry})
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleChatDeltas(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	var body struct {
		ClaimID string `json:"claimId"`
		Text    string `json:"text"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Text == "" {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.heldChat(w, r.PathValue("taskID"), body.ClaimID)
	if task == nil {
		return
	}
	task.chat.deltas = append(task.chat.deltas, body.Text)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleChatImage(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.heldChat(w, r.PathValue("taskID"), r.URL.Query().Get("claimId"))
	if task == nil {
		return
	}
	image, ok := task.chat.images[r.PathValue("sha256")]
	if !ok {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", image.mediaType)
	_, _ = w.Write(image.data)
}

func cloneStrings(values []string) []string {
	if values == nil {
		return []string{}
	}
	return slices.Clone(values)
}
