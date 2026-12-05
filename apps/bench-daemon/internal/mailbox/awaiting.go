package mailbox

import "sync"

// Awaiting is the questions the Forwarder has delivered to Dash and whose
// answers have not yet come back, so the Poller knows to ask for answers often.
// It is kept in memory only: after a restart the Poller asks at its slow pace
// until a new question is delivered. It is safe for concurrent use, and a nil
// *Awaiting holds nothing and ignores every change.
type Awaiting struct {
	mu  sync.Mutex
	ids map[string]struct{}

	once sync.Once
	wake chan struct{}
}

func (a *Awaiting) signal() chan struct{} {
	a.once.Do(func() { a.wake = make(chan struct{}, 1) })
	return a.wake
}

// Wake receives a value when the set goes from empty to nonempty, so a waiting
// Poller can ask at the busy pace at once. A nil *Awaiting never wakes.
func (a *Awaiting) Wake() <-chan struct{} {
	if a == nil {
		return nil
	}
	return a.signal()
}

// Add notes that the question was delivered.
func (a *Awaiting) Add(questionID string) {
	if a == nil {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.ids == nil {
		a.ids = map[string]struct{}{}
	}
	wasEmpty := len(a.ids) == 0
	a.ids[questionID] = struct{}{}
	if wasEmpty {
		select {
		case a.signal() <- struct{}{}:
		default:
		}
	}
}

// Remove notes that the question's answer is written, or that the agent
// settled it itself.
func (a *Awaiting) Remove(questionID string) {
	if a == nil {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	delete(a.ids, questionID)
}

// Any is true while at least one delivered question is still unanswered.
func (a *Awaiting) Any() bool {
	if a == nil {
		return false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.ids) > 0
}
