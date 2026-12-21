package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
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

// ErrTasksNotPermitted means Dash accepts the bench's key but the bench was
// paired without permission to run tasks.
var ErrTasksNotPermitted = errors.New("this bench was not paired with permission to run tasks")

const (
	taskNotClaimableCode = "TASK_NOT_CLAIMABLE"
	taskLeaseLostCode    = "TASK_LEASE_LOST"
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

// TaskOffers is what Dash says about the bench's tasks: those it may claim and
// those it already holds.
type TaskOffers struct {
	Offers []TaskOffer `json:"offers"`
	Held   []HeldTask  `json:"held"`
}

// TaskLease is Dash's answer to a lease renewal or a progress update.
type TaskLease struct {
	LeaseExpiresAt  time.Time `json:"leaseExpiresAt"`
	CancelRequested bool      `json:"cancelRequested"`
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
	answer, err := c.taskCall(ctx, http.MethodPost, benchID, "tasks/"+taskID+"/claim", key, nil)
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
	if assigned.Payload.ClaimID == "" {
		return standards.TaskAssignedV1{}, errors.New("read the claimed task: it has no claim id")
	}
	return assigned, nil
}

// RenewTaskLease tells Dash the bench is still working on a claimed task. It
// returns ErrTaskLeaseLost when the claim id is stale or the lease has lapsed.
func (c *Client) RenewTaskLease(ctx context.Context, benchID, key, taskID, claimID string) (TaskLease, error) {
	body, err := json.Marshal(struct {
		ClaimID string `json:"claimId"`
	}{ClaimID: claimID})
	if err != nil {
		return TaskLease{}, fmt.Errorf("encode the lease renewal: %w", err)
	}
	return c.taskLease(ctx, benchID, key, "tasks/"+taskID+"/lease", body)
}

// ReportTaskUpdate tells Dash how a claimed task is going, which also renews
// its lease. It returns ErrTaskLeaseLost when the claim id is stale or the
// lease has lapsed.
func (c *Client) ReportTaskUpdate(ctx context.Context, benchID, key string, message standards.TaskUpdateV1) (TaskLease, error) {
	body, err := json.Marshal(message)
	if err != nil {
		return TaskLease{}, fmt.Errorf("encode the task update: %w", err)
	}
	return c.taskLease(ctx, benchID, key, "tasks/"+message.Payload.TaskID+"/updates", body)
}

// ReportTaskResult tells Dash how a claimed task ended. Sending it again with
// the same claim id changes nothing. It returns ErrTaskLeaseLost when the claim
// id is stale.
func (c *Client) ReportTaskResult(ctx context.Context, benchID, key string, message standards.TaskResultV1) error {
	body, err := json.Marshal(message)
	if err != nil {
		return fmt.Errorf("encode the task result: %w", err)
	}
	_, err = c.taskCall(ctx, http.MethodPost, benchID, "tasks/"+message.Payload.TaskID+"/result", key, body)
	return err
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
	target := c.base.JoinPath("api/benches", benchID, route)

	request, err := http.NewRequestWithContext(ctx, method, target.String(), bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Accept", "application/json")
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}

	response, err := c.http.Do(request)
	if err != nil {
		return nil, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	answer, err := io.ReadAll(io.LimitReader(response.Body, maxAnswerBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read Dash's answer to %s: %w", route, err)
	}
	if len(answer) > maxAnswerBytes {
		return nil, fmt.Errorf("read Dash's answer to %s: it is over %d bytes", route, maxAnswerBytes)
	}

	switch response.StatusCode {
	case http.StatusOK, http.StatusCreated, http.StatusNoContent:
		return answer, nil
	case http.StatusUnauthorized:
		return nil, ErrKeyRejected
	case http.StatusForbidden:
		return nil, ErrTasksNotPermitted
	case http.StatusConflict:
		var refusal struct {
			Code string `json:"code"`
		}
		_ = json.Unmarshal(answer, &refusal)
		switch refusal.Code {
		case taskNotClaimableCode:
			return nil, ErrTaskNotClaimable
		case taskLeaseLostCode:
			return nil, ErrTaskLeaseLost
		}
	}
	return nil, &StatusError{Path: target.Path, Status: response.StatusCode}
}
