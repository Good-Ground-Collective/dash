package tasks

import standards "github.com/Good-Ground-Collective/dash/packages/standards/go"

// defaultCapacity is the slots a bench has when Dash does not say.
const defaultCapacity = 2

func (s *Supervisor) slotLimit() int {
	if s.capacity == nil {
		return defaultCapacity
	}
	return *s.capacity
}

func (s *Supervisor) hasFreeSlot() bool { return s.slots().HasRoom(s.slotLimit()) }

func (s *Supervisor) reserveSlot() bool { return s.slots().Enter(s.slotLimit()) }

func (s *Supervisor) releaseSlot() { s.slots().Leave() }

// holdSlots widens the one slot reserved for a claim to the slots the claimed
// task takes, and answers a function that gives them all back.
func (s *Supervisor) holdSlots(task standards.TaskAssignedV1Payload) (release func()) {
	held := 1
	if task.Slots != nil {
		held = *task.Slots
	}
	s.slots().Grow(held - 1)
	return func() { s.slots().LeaveN(held) }
}
