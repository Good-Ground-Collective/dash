package dash

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// ErrTaskNotClaimable means Dash will not hand the task to this bench: another
// bench took it, its owner cancelled it, or the bench already holds all the
// tasks it may run.
var ErrTaskNotClaimable = errors.New("Dash will not give this bench the task")

// ErrTaskLeaseLost means the bench no longer holds the task: its claim id is
// stale or the lease ran out. The runner is stopped and no result is sent.
var ErrTaskLeaseLost = errors.New("this bench no longer holds the task")

// ErrCredentialsRevoked means Dash revoked the credentials of the run, so it
// hands out no more of them.
var ErrCredentialsRevoked = errors.New("the credentials of this run were revoked")

// ErrTasksNotPermitted means Dash accepts the bench's key but the bench was
// paired without permission to run tasks.
var ErrTasksNotPermitted = errors.New("this bench was not paired with permission to run tasks")

const (
	taskNotClaimableCode = "TASK_NOT_CLAIMABLE"
	taskLeaseLostCode    = "TASK_LEASE_LOST"
	revokedCode          = "CREDENTIALS_REVOKED"
	taskAssignedKind     = "task.assigned"
)

// TaskOffer is a queued task Dash is willing to give the bench.
type TaskOffer struct {
	TaskID   string    `json:"taskId"`
	QueuedAt time.Time `json:"queuedAt"`
}

// HeldTask is a task the bench claimed and has not yet reported a result for.
type HeldTask struct {
	TaskID  string `json:"taskId"`
	ClaimID string `json:"claimId"`
}

// OpenChat is a chat the bench is still asked to keep: queued, held or
// resumable, as Dash counts it, with the state it is in.
type OpenChat struct {
	TaskID string `json:"taskId"`
	State  string `json:"state"`
}

// TaskOffers is what Dash says about the bench's tasks: those it may claim and
// those it already holds. Chats is every chat of the bench that has not ended,
// held or not, which is how the bench learns a resumable chat was closed or
// cancelled: it is no longer listed. It is nil when Dash does not say, as a
// Dash that predates the list does not, and empty when no chat is open.
type TaskOffers struct {
	// Capacity is how many slots the owner gives the bench, which a mission
	// takes several of. It is nil when Dash does not say.
	Capacity *int `json:"capacity,omitempty"`

	Offers []TaskOffer `json:"offers"`
	Held   []HeldTask  `json:"held"`
	Chats  []OpenChat  `json:"chats"`
}

// TaskLease is Dash's answer to a lease renewal or a progress update.
type TaskLease struct {
	LeaseExpiresAt  time.Time `json:"leaseExpiresAt"`
	CancelRequested bool      `json:"cancelRequested"`
	// CredentialsRevoked says the run is to stop and use its credentials no
	// more. A Dash that does not say means they stand.
	CredentialsRevoked bool `json:"credentialsRevoked"`
}

// FetchTasks asks Dash which tasks the bench may claim, oldest first, and which
// it holds. It returns ErrKeyRejected when Dash refuses the key and
// ErrTasksNotPermitted when the bench was paired without the task permission.
func (c *Client) FetchTasks(ctx context.Context, benchID, key string) (TaskOffers, error) {
	answer, err := c.taskCall(ctx, http.MethodGet, benchID, "tasks", key, nil)
	if err != nil {
		return TaskOffers{}, err
	}

	var offers TaskOffers
	if err := json.Unmarshal(answer, &offers); err != nil {
		return TaskOffers{}, fmt.Errorf("read the tasks: %w", err)
	}
	return offers, nil
}

// ClaimTask claims a task for the bench and returns the assignment, whose claim
// id every later call about the task must carry. It returns ErrTaskNotClaimable
// when the task is gone or the bench is full, and an error when Dash's answer
// is not a valid task.assigned.
func (c *Client) ClaimTask(ctx context.Context, benchID, key, taskID string) (standards.TaskAssignedV1, error) {
	route, err := taskRoute(taskID, "claim")
	if err != nil {
		return standards.TaskAssignedV1{}, fmt.Errorf("claim the task: %w", err)
	}
	answer, err := c.taskCall(ctx, http.MethodPost, benchID, route, key, nil)
	if err != nil {
		return standards.TaskAssignedV1{}, err
	}

	var assigned standards.TaskAssignedV1
	if err := json.Unmarshal(answer, &assigned); err != nil {
		return standards.TaskAssignedV1{}, fmt.Errorf("read the claimed task: %w", err)
	}
	if assigned.Kind != taskAssignedKind {
		return standards.TaskAssignedV1{}, fmt.Errorf("read the claimed task: message kind is %q, want %q", assigned.Kind, taskAssignedKind)
	}
	if assigned.Payload.TaskID != taskID {
		return standards.TaskAssignedV1{}, fmt.Errorf("read the claimed task: it is for task %q, want %q", assigned.Payload.TaskID, taskID)
	}
	if assigned.Payload.ClaimID == "" {
		return standards.TaskAssignedV1{}, errors.New("read the claimed task: it has no claim id")
	}
	return assigned, nil
}

// RenewTaskLease tells Dash the bench is still working on a claimed task. It
// returns ErrTaskLeaseLost when the claim id is stale or the lease has lapsed.
func (c *Client) RenewTaskLease(ctx context.Context, benchID, key, taskID, claimID string) (TaskLease, error) {
	route, err := taskRoute(taskID, "lease")
	if err != nil {
		return TaskLease{}, fmt.Errorf("renew the task lease: %w", err)
	}
	body, err := json.Marshal(struct {
		ClaimID string `json:"claimId"`
	}{ClaimID: claimID})
	if err != nil {
		return TaskLease{}, fmt.Errorf("encode the lease renewal: %w", err)
	}
	return c.taskLease(ctx, benchID, key, route, body)
}

// ReportTaskUpdate tells Dash how a claimed task is going, which also renews
// its lease. It returns ErrTaskLeaseLost when the claim id is stale or the
// lease has lapsed.
func (c *Client) ReportTaskUpdate(ctx context.Context, benchID, key string, message standards.TaskUpdateV1) (TaskLease, error) {
	route, err := taskRoute(message.Payload.TaskID, "updates")
	if err != nil {
		return TaskLease{}, fmt.Errorf("report the task update: %w", err)
	}
	body, err := json.Marshal(message)
	if err != nil {
		return TaskLease{}, fmt.Errorf("encode the task update: %w", err)
	}
	return c.taskLease(ctx, benchID, key, route, body)
}

// ReportTaskResult tells Dash how a claimed task ended. Sending it again with
// the same claim id changes nothing. It returns ErrTaskLeaseLost when the claim
// id is stale.
func (c *Client) ReportTaskResult(ctx context.Context, benchID, key string, message standards.TaskResultV1) error {
	route, err := taskRoute(message.Payload.TaskID, "result")
	if err != nil {
		return fmt.Errorf("report the task result: %w", err)
	}
	body, err := json.Marshal(message)
	if err != nil {
		return fmt.Errorf("encode the task result: %w", err)
	}
	_, err = c.taskCall(ctx, http.MethodPost, benchID, route, key, body)
	return err
}

// taskRoute is the route of one action on one task, with the task id escaped
// as a single path segment. An id that is empty, or that is "." or "..", would
// change which route is called, so it is refused.
func taskRoute(taskID, action string) (string, error) {
	if taskID == "" {
		return "", errors.New("task id is empty")
	}
	if taskID == "." || taskID == ".." {
		return "", fmt.Errorf("task id %q is not a valid path segment", taskID)
	}
	return "tasks/" + url.PathEscape(taskID) + "/" + action, nil
}

func (c *Client) taskLease(ctx context.Context, benchID, key, route string, body []byte) (TaskLease, error) {
	answer, err := c.taskCall(ctx, http.MethodPost, benchID, route, key, body)
	if err != nil {
		return TaskLease{}, err
	}

	var lease TaskLease
	if err := json.Unmarshal(answer, &lease); err != nil {
		return TaskLease{}, fmt.Errorf("read the task lease: %w", err)
	}
	return lease, nil
}

// taskCall sends one task request and answers the body of a successful reply.
// Dash's task refusals come back as the package's sentinel errors.
func (c *Client) taskCall(ctx context.Context, method, benchID, route, key string, body []byte) ([]byte, error) {
	answer, err := c.taskExchange(ctx, exchangeRequest{method: method, benchID: benchID, route: route, key: key, body: body})
	return answer.body, err
}

// exchangeRequest is one task request: where it goes, what it carries and how much
// of the answer is read.
type exchangeRequest struct {
	method  string
	benchID string
	route   string
	key     string
	body    []byte
	query   url.Values

	// accept is the Accept header, application/json when empty. maxAnswer is the
	// most bytes read of the answer, maxAnswerBytes when zero.
	accept    string
	maxAnswer int
}

// taskAnswer is the body of a successful reply and the content type it came with.
type taskAnswer struct {
	body        []byte
	contentType string
}

// taskExchange sends the request and answers the successful reply. Dash's task
// refusals come back as the package's sentinel errors.
func (c *Client) taskExchange(ctx context.Context, exchange exchangeRequest) (taskAnswer, error) {
	target := c.base.JoinPath("api/benches", exchange.benchID, exchange.route)
	target.RawQuery = exchange.query.Encode()
	maxAnswer := cmp.Or(exchange.maxAnswer, maxAnswerBytes)

	request, err := http.NewRequestWithContext(ctx, exchange.method, target.String(), bytes.NewReader(exchange.body))
	if err != nil {
		return taskAnswer{}, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+exchange.key)
	request.Header.Set("Accept", cmp.Or(exchange.accept, "application/json"))
	if exchange.body != nil {
		request.Header.Set("Content-Type", "application/json")
	}

	response, err := c.http.Do(request)
	if err != nil {
		return taskAnswer{}, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	answer, err := io.ReadAll(io.LimitReader(response.Body, int64(maxAnswer)+1))
	if err != nil {
		return taskAnswer{}, fmt.Errorf("read Dash's answer to %s: %w", exchange.route, err)
	}
	if len(answer) > maxAnswer {
		return taskAnswer{}, fmt.Errorf("read Dash's answer to %s: it is over %d bytes", exchange.route, maxAnswer)
	}

	switch response.StatusCode {
	case http.StatusOK, http.StatusCreated, http.StatusNoContent:
		return taskAnswer{body: answer, contentType: response.Header.Get("Content-Type")}, nil
	case http.StatusUnauthorized:
		return taskAnswer{}, ErrKeyRejected
	case http.StatusForbidden:
		return taskAnswer{}, ErrTasksNotPermitted
	}

	var refusal struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(answer, &refusal)
	if response.StatusCode == http.StatusConflict {
		switch refusal.Code {
		case taskNotClaimableCode:
			return taskAnswer{}, ErrTaskNotClaimable
		case taskLeaseLostCode:
			return taskAnswer{}, ErrTaskLeaseLost
		case revokedCode:
			return taskAnswer{}, ErrCredentialsRevoked
		}
	}
	return taskAnswer{}, &StatusError{Path: target.Path, Status: response.StatusCode, Code: refusal.Code}
}
