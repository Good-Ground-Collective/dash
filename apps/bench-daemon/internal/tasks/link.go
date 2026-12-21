package tasks

import (
	"context"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// Link is how the Supervisor talks to Dash as this bench.
type Link interface {
	// FetchTasks asks which queued tasks Dash will give the bench.
	FetchTasks(ctx context.Context) (dash.TaskOffers, error)
	// ClaimTask claims one offered task.
	ClaimTask(ctx context.Context, taskID string) (standards.TaskAssignedV1, error)
	// RenewTaskLease tells Dash the bench still works on a task.
	RenewTaskLease(ctx context.Context, taskID, claimID string) (dash.TaskLease, error)
	// ReportTaskUpdate tells Dash how a task is going, which renews its lease.
	ReportTaskUpdate(ctx context.Context, message standards.TaskUpdateV1) (dash.TaskLease, error)
	// ReportTaskResult tells Dash how a task ended.
	ReportTaskResult(ctx context.Context, message standards.TaskResultV1) error
}
