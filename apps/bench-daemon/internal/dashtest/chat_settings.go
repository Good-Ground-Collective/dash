package dashtest

import "github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"

// ChooseChatSettings is the owner choosing a chat's model and effort without
// writing to it. A setting not named stays as it is.
func (s *Server) ChooseChatSettings(taskID string, settings dash.ChatSettings) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	if task := s.tasks.find(taskID); task != nil {
		task.chat.choose(settings)
	}
}

// SendChatSettingsMessage is SendChatMessage with a change of model or effort,
// which also becomes the chat's choice.
func (s *Server) SendChatSettingsMessage(taskID, text string, settings dash.ChatSettings) string {
	s.ChooseChatSettings(taskID, settings)
	return s.addChatMessage(taskID, fakeMessage{text: text, settings: settings})
}

// OmitChatSettings makes the fake assign and tell as a Mission Control that
// predates a chat's model and effort does, while on.
func (s *Server) OmitChatSettings(on bool) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	s.tasks.noChatSettings = on
}

func (c *chatRecord) choose(settings dash.ChatSettings) {
	if settings.Model.Named {
		c.model = settings.Model.Value
	}
	if settings.Effort.Named {
		c.effort = settings.Effort.Value
	}
}

// messageSettings is what an answer says of the message's settings.
func (t *taskStore) messageSettings(message *fakeMessage) dash.ChatSettings {
	if t.noChatSettings {
		return dash.ChatSettings{}
	}
	return message.settings
}
