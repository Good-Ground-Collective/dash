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
	// RunCredentials fetches the credentials of one run of a task.
	RunCredentials(ctx context.Context, taskID, claimID string) (dash.RunCredentials, error)
	// ReportTaskUpdate tells Dash how a task is going, which renews its lease.
	ReportTaskUpdate(ctx context.Context, message standards.TaskUpdateV1) (dash.TaskLease, error)
	// ReportTaskResult tells Dash how a task ended.
	ReportTaskResult(ctx context.Context, message standards.TaskResultV1) error
	// FetchChatMessages asks Dash for the owner messages of a chat the bench
	// holds that it has not acknowledged, those take names, and whether the
	// owner asked for an interrupt.
	FetchChatMessages(ctx context.Context, taskID, claimID string, take dash.MessageTake) (dash.ChatMessages, error)
	// AckChatMessages tells Dash the messages reached the chat's agent.
	AckChatMessages(ctx context.Context, taskID, claimID string, messageIDs []string) error
	// ReportTranscript stores finished lines of a chat, each under its seq.
	ReportTranscript(ctx context.Context, taskID, claimID string, entries []dash.TranscriptEntry) error
	// ReportDeltas shows the owner the text the agent just wrote, storing none.
	ReportDeltas(ctx context.Context, taskID, claimID, text string) error
	// ReportSessionOptions tells Dash what a chat's session offers, replacing
	// what it was told before.
	ReportSessionOptions(ctx context.Context, taskID, claimID string, options dash.SessionOptions) error
	// FetchTaskImage downloads an image the owner attached to a message.
	FetchTaskImage(ctx context.Context, taskID, claimID, sha256 string) (dash.TaskImage, error)
}
