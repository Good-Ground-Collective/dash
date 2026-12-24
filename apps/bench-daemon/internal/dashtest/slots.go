package dashtest

// SetCapacity makes the offers say the bench has capacity slots, and holds
// claims to it. Zero leaves it unsaid and allows two, as an older Dash does.
func (s *Server) SetCapacity(capacity int) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	s.tasks.capacity = capacity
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
