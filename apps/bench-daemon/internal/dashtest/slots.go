package dashtest

import standards "github.com/Good-Ground-Collective/dash/packages/standards/go"

// SetCapacity makes the offers say the bench has capacity slots, and holds
// claims to it. Zero leaves it unsaid and allows two, as an older Dash does.
func (s *Server) SetCapacity(capacity int) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	s.tasks.capacity = capacity
}

// QueueMission records that a person started the mission as a chat with the
// bench, and answers the chat's id. It takes one slot more than the tickets it
// works on at once.
func (s *Server) QueueMission(question string, mission standards.TaskAssignedV1PayloadMission) string {
	id := s.queueTask(question, "chat")
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	s.tasks.find(id).mission = &mission
	return id
}

func (t *fakeTask) slots() int {
	if t.mission == nil {
		return 1
	}
	return 1 + t.mission.TicketsInFlight
}

func (t *taskStore) freeSlots() int {
	free := t.capacity
	if free == 0 {
		free = benchTaskLimit
	}
	for _, task := range t.held() {
		free -= task.slots()
	}
	return free
}
