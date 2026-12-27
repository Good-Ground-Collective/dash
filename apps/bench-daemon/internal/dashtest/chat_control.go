package dashtest

import "github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"

// ownerAsks is what the owner asked of a chat that the bench has yet to be
// told. A read of the chat's messages takes it.
type ownerAsks struct {
	interrupt bool
	control   dash.MissionControl
}

// ControlChat is the owner pausing, resuming or stopping a mission chat, which
// Dash tells the bench once.
func (s *Server) ControlChat(taskID string, control dash.MissionControl) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	if task := s.tasks.find(taskID); task != nil {
		task.chat.control = control
		task.stopRequested = task.stopRequested || control == dash.ControlStop
	}
}
