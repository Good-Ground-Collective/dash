package dashtest

import (
	"cmp"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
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
	taskResumable
)

// taskStore is what the fake Dash holds of the tasks queued for the bench.
type taskStore struct {
	mu      sync.Mutex
	tasks   []*fakeTask
	updates []json.RawMessage
	results []json.RawMessage
	refuse  bool

	olderDash

	assignments int

	credentialRefusal string

	// capacity is what the offers say the bench has, or 0 to leave it unsaid.
	capacity int
}

type fakeTask struct {
	id              string
	question        string
	queuedAt        time.Time
	state           taskState
	claimID         string
	leaseExpiresAt  time.Time
	cancelRequested bool
	// revoked says the claim's credentials were revoked, and sessionID is the
	// session the latest applied update named.
	revoked   bool
	sessionID *string
	// stopRequested says the owner stopped the mission.
	stopRequested bool

	kind            string
	claims          int
	lastSeq         int
	resumeSessionID *string

	chat chatRecord

	agentID *string
	work    *string
	// credentials is nil until the task has been given some.
	credentials *dash.RunCredentials

	mission *standards.TaskAssignedV1PayloadMission

	// sandbox and network are where the task asks to run, nil when it says
	// nothing.
	sandbox, network *string
}

// QueueTask records that a person asked the bench a question, and answers the
// task's id. The bench is offered it until it claims it or it is cancelled.
func (s *Server) QueueTask(question string) string { return s.queueTask(question, "research") }

// QueueChat records that a person started a chat with the bench, and answers
// the chat's id. It is offered like a task, with the limits a chat has.
func (s *Server) QueueChat(question string) string { return s.queueTask(question, "chat") }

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

// PlaceTask sets where the task asks to run and what it may reach, either of
// which "" leaves unsaid.
func (s *Server) PlaceTask(taskID, sandbox, network string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	said := func(value string) *string {
		if value == "" {
			return nil
		}
		return &value
	}
	if task := s.tasks.find(taskID); task != nil {
		task.sandbox, task.network = said(sandbox), said(network)
	}
}

// HoldSession makes the queued chat one an earlier claim left with the session
// to resume.
func (s *Server) HoldSession(taskID, sessionID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	if task := s.tasks.find(taskID); task != nil {
		task.resumeSessionID = &sessionID
	}
}

// QueueAgentTask records a task of the kind, research or chat, that runs as the
// agent, and answers its id. Its run-credentials route answers credentials.
func (s *Server) QueueAgentTask(question, kind, agentID string, credentials dash.RunCredentials) string {
	id := s.queueTask(question, kind)
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(id)
	task.agentID, task.work, task.credentials = &agentID, new(dash.WorkAgent), &credentials
	return id
}

// QueuePersonalTask records a task of the kind, research or chat, with no agent
// that runs as the person who started it, and answers its id. Its
// run-credentials route answers credentials as a personal run's.
func (s *Server) QueuePersonalTask(question, kind string, credentials dash.RunCredentials) string {
	id := s.queueTask(question, kind)
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(id)
	task.work, task.credentials = new(dash.WorkPersonal), &credentials
	return id
}

// QueuePersonalMission is QueueMission for a mission with no agent that runs as
// the person who started it, with credentials as QueuePersonalTask has them.
func (s *Server) QueuePersonalMission(question string, mission standards.TaskAssignedV1PayloadMission, credentials dash.RunCredentials) string {
	id := s.QueuePersonalTask(question, "chat", credentials)
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	s.tasks.find(id).mission = &mission
	return id
}

// RotateRunCredentials makes the run-credentials route answer credentials for
// the task from now on, as Dash does once a run's tokens have changed.
func (s *Server) RotateRunCredentials(taskID string, credentials dash.RunCredentials) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	if task := s.tasks.find(taskID); task != nil {
		task.credentials = &credentials
	}
}

// RefuseRunCredentials makes the run-credentials route answer 409 with code, as
// Mission Control does when it cannot gather an agent's credentials.
func (s *Server) RefuseRunCredentials(code string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()
	s.tasks.credentialRefusal = code
}

// ResumeChat is the owner writing to a chat whose bench reported it resumable:
// the chat is offered again with the session to resume. A chat that is not
// resumable is left as it is.
func (s *Server) ResumeChat(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	if task := s.tasks.find(taskID); task != nil && task.state == taskResumable {
		task.state = taskQueued
	}
}

// IsResumable says whether the bench reported the chat resumable and Dash has
// not offered it again.
func (s *Server) IsResumable(taskID string) bool {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(taskID)
	return task != nil && task.state == taskResumable
}

func (s *Server) queueTask(question, kind string) string {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	id := fmt.Sprintf("task-%d", len(s.tasks.tasks)+1)
	queuedAt := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC).Add(time.Duration(len(s.tasks.tasks)) * time.Minute)
	s.tasks.tasks = append(s.tasks.tasks, &fakeTask{id: id, question: question, queuedAt: queuedAt, kind: kind})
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

// RequestTaskCancel is the owner cancelling a task. A queued or resumable task
// is cancelled at once; a claimed one is told to stop in the answer to its next lease
// renewal or update.
func (s *Server) RequestTaskCancel(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(taskID)
	if task == nil {
		return
	}
	switch task.state {
	case taskQueued, taskResumable:
		task.state = taskCancelled
	case taskClaimed:
		task.cancelRequested = true
	}
}

// RevokeTaskCredentials revokes the credentials of a claimed task, as Mission
// Control does, and leaves a task that is not claimed as it is. Every lease and
// update answer then carries credentialsRevoked, the lease is extended no more
// and the run-credentials route answers 409 CREDENTIALS_REVOKED.
//
// A chat or mission so marked that only reports that it could not go on (failed
// with credentials_revoked, credentials_unavailable or claude_auth_failed, or
// cancelled), reports itself resumable or lets its lease lapse is made resumable
// with its session and no claim, and a mission is queued again at once. An
// owner's cancel or stop wins over that, and every other result still ends the
// task.
func (s *Server) RevokeTaskCredentials(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	if task := s.tasks.find(taskID); task != nil && task.state == taskClaimed {
		task.revoked = true
	}
}

// makeResumable ends the claim of a task whose credentials were revoked and
// keeps it for another, with the session to resume.
func (t *fakeTask) makeResumable(sessionID *string) {
	t.resumeSessionID = cmp.Or(sessionID, t.sessionID, t.resumeSessionID)
	t.revoked, t.claimID = false, ""
	switch {
	case t.cancelRequested || t.stopRequested:
		t.state = taskCancelled
	case t.mission != nil || t.chat.hasPending():
		t.state = taskQueued
	default:
		t.state = taskResumable
	}
}

// ExpireTaskLease lets a claimed task's lease run out, as when the bench was
// out of touch for too long. Every later call about it answers TASK_LEASE_LOST.
// A chat or mission whose credentials were revoked is made resumable.
func (s *Server) ExpireTaskLease(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(taskID)
	switch {
	case task == nil || task.state != taskClaimed:
	case task.revoked && task.kind == "chat":
		task.makeResumable(nil)
	default:
		task.state = taskLeaseExpired
	}
}

// RequeueLapsedMission offers a mission whose lease ran out again, with the
// session to resume if it had one, as Mission Control does.
func (s *Server) RequeueLapsedMission(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	if task := s.tasks.find(taskID); task != nil && task.mission != nil && task.state == taskLeaseExpired {
		task.state = taskQueued
	}
}

// EndChat ends the chat whatever state it is in, as Mission Control does when
// it gives up on one, so it is no longer listed as open.
func (s *Server) EndChat(taskID string) {
	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	if task := s.tasks.find(taskID); task != nil {
		task.state = taskCancelled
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

func writeJSON(w http.ResponseWriter, value any) {
	encoded, err := json.Marshal(value)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(encoded)
}

func writeTaskRefusal(w http.ResponseWriter, code string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusConflict)
	_ = json.NewEncoder(w).Encode(struct {
		Code string `json:"code"`
	}{Code: code})
}

func (s *Server) handleTasks(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedForTasks(w, r) {
		return
	}

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	held := s.tasks.held()
	free := s.tasks.freeSlots()
	answer := dash.TaskOffers{Offers: []dash.TaskOffer{}, Held: []dash.HeldTask{}}
	if s.tasks.capacity > 0 {
		answer.Capacity = new(s.tasks.capacity)
	}
	for _, task := range s.tasks.tasks {
		if task.state != taskQueued || len(answer.Offers) >= free {
			continue
		}
		answer.Offers = append(answer.Offers, dash.TaskOffer{TaskID: task.id, QueuedAt: task.queuedAt})
	}
	for _, task := range held {
		answer.Held = append(answer.Held, dash.HeldTask{TaskID: task.id, ClaimID: task.claimID})
	}
	if !s.tasks.hideChats {
		answer.Chats = s.tasks.openChats()
	}
	writeJSON(w, answer)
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
	if task.state != taskQueued || task.slots() > s.tasks.freeSlots() {
		writeTaskRefusal(w, "TASK_NOT_CLAIMABLE")
		return
	}

	s.tasks.assignments++
	task.claims++
	task.state = taskClaimed
	task.claimID = "claim-" + task.id
	if task.claims > 1 {
		task.claimID = fmt.Sprintf("claim-%s-%d", task.id, task.claims)
	}
	task.leaseExpiresAt = time.Now().UTC().Add(taskLeaseTTL)
	limits := standards.TaskAssignedV1PayloadLimits{MaxRunSeconds: 1800, PermissionWaitSeconds: 900}
	if task.kind == "chat" {
		limits.SilenceLimitSeconds, limits.IdleTimeoutSeconds = new(600), new(300)
	}
	assigned := standards.TaskAssignedV1{
		SchemaVersion: standards.TaskAssignedV1Version,
		Kind:          "task.assigned",
		ID:            fmt.Sprintf("00000000-0000-4000-8000-%012d", s.tasks.assignments),
		EmittedAt:     time.Now().UTC(),
		Payload: standards.TaskAssignedV1Payload{
			TaskID:          task.id,
			AgentID:         task.agentID,
			Mission:         task.mission,
			Sandbox:         task.sandbox,
			Network:         task.network,
			Work:            task.work,
			Slots:           new(task.slots()),
			ClaimID:         task.claimID,
			ThreadID:        "thread-1",
			OwnerID:         "owner-1",
			Kind:            cmp.Or(task.kind, "research"),
			Question:        task.question,
			Earlier:         []standards.TaskAssignedV1PayloadEarlierElem{},
			LeaseExpiresAt:  task.leaseExpiresAt,
			Limits:          limits,
			QueuedAt:        task.queuedAt,
			ResumeSessionID: task.resumeSessionID,
			Model:           task.chat.model,
			Effort:          task.chat.effort,
		},
	}
	if s.tasks.noChatSettings {
		assigned.SchemaVersion, assigned.Payload.Model, assigned.Payload.Effort = "1.6", nil, nil
	}
	writeJSON(w, assigned)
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

func (s *Server) handleTaskRunCredentials(w http.ResponseWriter, r *http.Request) {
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

	s.tasks.mu.Lock()
	defer s.tasks.mu.Unlock()

	task := s.tasks.find(r.PathValue("taskID"))
	if task != nil && task.credentials == nil && task.agentID == nil && s.options.PersonalCredentials != nil {
		task.work, task.credentials = new(dash.WorkPersonal), s.options.PersonalCredentials
	}
	switch {
	case task == nil:
		w.WriteHeader(http.StatusNotFound)
	case task.state != taskClaimed || task.claimID != body.ClaimID || !time.Now().Before(task.leaseExpiresAt):
		writeTaskRefusal(w, "TASK_LEASE_LOST")
	case task.revoked:
		writeTaskRefusal(w, "CREDENTIALS_REVOKED")
	case task.credentials == nil:
		w.WriteHeader(http.StatusNotFound)
	case s.tasks.credentialRefusal != "":
		writeTaskRefusal(w, s.tasks.credentialRefusal)
	default:
		writeJSON(w, task.answeredCredentials())
	}
}

// answeredCredentials are the task's credentials under the work it was queued
// with, unless they name one.
func (t *fakeTask) answeredCredentials() dash.RunCredentials {
	credentials := *t.credentials
	if t.work != nil {
		credentials.Work = cmp.Or(credentials.Work, *t.work)
	}
	return credentials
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

	s.renewLease(w, message.Payload.TaskID, message.Payload.ClaimID, &updateReport{raw: raw, payload: message.Payload})
}

// updateReport is a task.update the bench sent, raw and decoded.
type updateReport struct {
	raw     json.RawMessage
	payload standards.TaskUpdateV1Payload
}

// renewLease renews the lease of the claimed task and answers it, applying the
// update when there is one. As Mission Control does, it ignores an update whose
// seq is no higher than the last it applied, whichever claim sent it: the seq
// is never reset.
func (s *Server) renewLease(w http.ResponseWriter, taskID, claimID string, update *updateReport) {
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

	if !task.revoked {
		task.leaseExpiresAt = time.Now().UTC().Add(taskLeaseTTL)
	}
	lease := dash.TaskLease{
		LeaseExpiresAt:     task.leaseExpiresAt,
		CancelRequested:    task.cancelRequested,
		CredentialsRevoked: task.revoked,
	}
	if update != nil && update.payload.Seq != nil {
		if *update.payload.Seq <= task.lastSeq {
			update = nil
		} else {
			task.lastSeq = *update.payload.Seq
		}
	}
	if update != nil {
		s.tasks.updates = append(s.tasks.updates, update.raw)
		task.sessionID = cmp.Or(update.payload.SessionID, task.sessionID)
		switch {
		case update.payload.State != "resumable" || task.kind != "chat":
		case task.revoked:
			task.makeResumable(update.payload.SessionID)
		default:
			task.state = taskResumable
			task.resumeSessionID = update.payload.SessionID
			if task.chat.hasPending() {
				task.state = taskQueued
			}
		}
	}
	writeJSON(w, lease)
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
		if task.revoked && task.kind == "chat" && gaveUp(message.Payload) {
			task.makeResumable(message.Payload.SessionID)
		} else {
			task.state = taskFinished
		}
		s.tasks.results = append(s.tasks.results, raw)
		w.WriteHeader(http.StatusNoContent)
	default:
		writeTaskRefusal(w, "TASK_LEASE_LOST")
	}
}

// gaveUp says whether the result of a marked chat only says that its bench could
// not go on.
func gaveUp(result standards.TaskResultV1Payload) bool {
	if result.Outcome != standards.TaskResultV1PayloadOutcomeFailed {
		return result.Outcome == standards.TaskResultV1PayloadOutcomeCancelled
	}
	return result.Failure != nil && slices.Contains(
		[]string{"credentials_revoked", "credentials_unavailable", "claude_auth_failed"}, result.Failure.Code)
}
