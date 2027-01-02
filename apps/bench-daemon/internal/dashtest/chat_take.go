package dashtest

import (
	"fmt"
	"net/url"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
)

// olderDash is which newer behaviours the fake leaves out, as a Dash that
// predates them does.
type olderDash struct {
	// hideChats leaves the list of open chats out of the offers.
	hideChats bool
	// ignoreTake answers every waiting message, whatever a read's take names.
	ignoreTake bool
	// noSessionOptions answers 404 to a report of a chat's session options.
	noSessionOptions bool
	// noChatSettings assigns tasks as task.assigned 1.6, and leaves the model
	// and effort out of assignments and messages.
	noChatSettings bool
}

func (o olderDash) urgentOnly(query url.Values) bool {
	return !o.ignoreTake && query.Get("take") == string(dash.TakeUrgent)
}

// SendUrgentChatMessage is the owner writing to a chat a message to be read at
// once, and answers its id.
func (s *Server) SendUrgentChatMessage(taskID, text string) string {
	return s.addChatMessage(taskID, fakeMessage{text: text, sendNow: true})
}

// IgnoreMessageTake makes every read of a chat's messages answer all of them
// while on, as a Dash that predates take does.
func (s *Server) IgnoreMessageTake(on bool) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	s.tasks.ignoreTake = on
}

func (s *Server) addChatMessage(taskID string, message fakeMessage) string {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(taskID)
	if task == nil {
		return ""
	}
	task.chat.nextNumber++
	message.id = fmt.Sprintf("message-%s-%d", taskID, task.chat.nextNumber)
	message.seq = task.chat.nextNumber
	task.chat.messages = append(task.chat.messages, &message)
	if task.state == taskResumable {
		task.state = taskQueued
	}
	return message.id
}
