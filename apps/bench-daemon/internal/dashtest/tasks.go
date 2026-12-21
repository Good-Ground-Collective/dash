package dashtest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	benchTaskLimit = 2
	taskLeaseTTL   = 120 * time.Second
)

type taskState int

const (
	taskQueued taskState = iota
	taskClaimed
	taskFinished
	taskCancelled
	taskLeaseExpired
)

// taskStore is what the fake Dash holds of the tasks queued for the bench.
type taskStore struct {
	mu      sync.Mutex
	tasks   []*fakeTask
	updates []json.RawMessage
	results []json.RawMessage
	refuse  bool
}

type fakeTask struct {
	id              string
	question        string
	queuedAt        time.Time
	state           taskState
	claimID         string
	leaseExpiresAt  time.Time
	cancelRequested bool
}

// QueueTask records that a person asked the bench a question, and answers the
// task's id. The bench is offered it until it claims it or it is cancelled.
func (s *Server) QueueTask(question string) string {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	id := fmt.Sprintf("task-%d", len(s.tasks.tasks)+1)
	queuedAt := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC).Add(time.Duration(len(s.tasks.tasks)) * time.Minute)
	s.tasks.tasks = append(s.tasks.tasks, &fakeTask{id: id, question: question, queuedAt: queuedAt})
	return id
}

// TaskUpdates are the task.update messages accepted, oldest first.
func (s *Server) TaskUpdates() []json.RawMessage {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	return slices.Clone(s.tasks.updates)
}

// TaskResults are the task.result messages accepted, oldest first. A result
// sent again with the same claim id is answered but not kept twice.
func (s *Server) TaskResults() []json.RawMessage {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	return slices.Clone(s.tasks.results)
}

// RequestTaskCancel is the owner cancelling a task. A queued task is cancelled
// at once; a claimed one is told to stop in the answer to its next lease
// renewal or update.
func (s *Server) RequestTaskCancel(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(taskID)
	if task == nil {
		return
	}
	switch task.state {
	case taskQueued:
		task.state = taskCancelled
	case taskClaimed:
		task.cancelRequested = true
	}
}

// ExpireTaskLease lets a claimed task's lease run out, as when the bench was
// out of touch for too long. Every later call about it answers TASK_LEASE_LOST.
func (s *Server) ExpireTaskLease(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	if task := s.tasks.find(taskID); task != nil && task.state == taskClaimed {
		task.state = taskLeaseExpired
	}
}

// RefuseTasks makes every task route answer 403 while on, as Mission Control
// does for a bench paired without the task permission.
func (s *Server) RefuseTasks(on bool) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	s.tasks.refuse = on
}

func (t *taskStore) find(taskID string) *fakeTask {
	for _, task := range t.tasks {
		if task.id == taskID {
			return task
		}
	}
	return nil
}

func (t *taskStore) held() []*fakeTask {
	return slices.DeleteFunc(slices.Clone(t.tasks), func(task *fakeTask) bool { return task.state != taskClaimed })
}

func (s *Server) authorizedForTasks(w http.ResponseWriter, r *http.Request) bool {
	token, bearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !bearer || token != s.options.APIKey {
		w.WriteHeader(http.StatusUnauthorized)
		return false
	}

	s.tasks.mu.Lock()
	refuse := s.tasks.refuse
	s.tasks.mu.Unlock()
	if refuse || r.PathValue("benchID") != s.options.BenchID {
		w.WriteHeader(http.StatusForbidden)
		return false
	}
	return true
}

func writeTaskRefusal(w http.ResponseWriter, code string) {
	w.WriteHeader(http.StatusConflict)
	_, _ = fmt.Fprintf(w, `{"code":%q}`, code)
}

func (s *Server) handleTasks(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	held := s.tasks.held()
	free := benchTaskLimit - len(held)
	offers := []string{}
	for _, task := range s.tasks.tasks {
		if task.state != taskQueued || len(offers) >= free {
			continue
		}
		offers = append(offers, fmt.Sprintf(`{"taskId":%q,"queuedAt":%q}`, task.id, task.queuedAt.Format(time.RFC3339)))
	}
	heldTasks := []string{}
	for _, task := range held {
		heldTasks = append(heldTasks, fmt.Sprintf(`{"taskId":%q,"claimId":%q}`, task.id, task.claimID))
	}
	_, _ = fmt.Fprintf(w, `{"offers":[%s],"held":[%s]}`, strings.Join(offers, ","), strings.Join(heldTasks, ","))
}

func (s *Server) handleTaskClaim(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(r.PathValue("taskID"))
	if task == nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if task.state != taskQueued || len(s.tasks.held()) >= benchTaskLimit {
		writeTaskRefusal(w, "TASK_NOT_CLAIMABLE")
		return
	}

	task.state = taskClaimed
	task.claimID = fmt.Sprintf("claim-%s", task.id)
	task.leaseExpiresAt = time.Now().UTC().Add(taskLeaseTTL)
	_, _ = fmt.Fprintf(w,
		`{"schemaVersion":"1.0","kind":"task.assigned","id":"6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f","emittedAt":%q,"payload":{"taskId":%q,"claimId":%q,"threadId":"thread-1","ownerId":"owner-1","kind":"research","question":%q,"earlier":[],"links":{},"leaseExpiresAt":%q,"limits":{"maxRunSeconds":1800,"permissionWaitSeconds":900},"queuedAt":%q}}`,
		time.Now().UTC().Format(time.RFC3339), task.id, task.claimID, task.question,
		task.leaseExpiresAt.Format(time.RFC3339), task.queuedAt.Format(time.RFC3339))
}

func (s *Server) handleTaskLease(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	var body struct {
		ClaimID string `json:"claimId"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.ClaimID == "" {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.renewLease(w, r.PathValue("taskID"), body.ClaimID, nil)
}

func (s *Server) handleTaskUpdate(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	var raw json.RawMessage
	var message standards.TaskUpdateV1
	if err := json.NewDecoder(r.Body).Decode(&raw); err != nil || json.Unmarshal(raw, &message) != nil ||
		message.Kind != "task.update" || message.Payload.TaskID != r.PathValue("taskID") {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.renewLease(w, message.Payload.TaskID, message.Payload.ClaimID, raw)
}

func (s *Server) renewLease(w http.ResponseWriter, taskID, claimID string, update json.RawMessage) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(taskID)
	if task == nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if task.state != taskClaimed || task.claimID != claimID {
		writeTaskRefusal(w, "TASK_LEASE_LOST")
		return
	}

	task.leaseExpiresAt = time.Now().UTC().Add(taskLeaseTTL)
	if update != nil {
		s.tasks.updates = append(s.tasks.updates, update)
	}
	_, _ = fmt.Fprintf(w, `{"leaseExpiresAt":%q,"cancelRequested":%t}`, task.leaseExpiresAt.Format(time.RFC3339), task.cancelRequested)
}

func (s *Server) handleTaskResult(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	var raw json.RawMessage
	var message standards.TaskResultV1
	if err := json.NewDecoder(r.Body).Decode(&raw); err != nil || json.Unmarshal(raw, &message) != nil ||
		message.Kind != "task.result" || message.Payload.TaskID != r.PathValue("taskID") {
		w.WriteHeader(http.StatusBadRequest)
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(message.Payload.TaskID)
	if task == nil {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	if task.claimID != message.Payload.ClaimID {
		writeTaskRefusal(w, "TASK_LEASE_LOST")
		return
	}
	switch task.state {
	case taskFinished:
		w.WriteHeader(http.StatusNoContent)
	case taskClaimed:
		task.state = taskFinished
		s.tasks.results = append(s.tasks.results, raw)
		w.WriteHeader(http.StatusNoContent)
	default:
		writeTaskRefusal(w, "TASK_LEASE_LOST")
	}
}
