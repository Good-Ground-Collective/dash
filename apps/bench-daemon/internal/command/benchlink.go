package command

import (
	"context"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// benchLink is how the sampler talks to Dash as this bench. It reads the key
// again for every request, so a bench paired again while the daemon runs is
// picked up, and a key Dash has revoked is retried rather than remembered.
type benchLink struct {
	daemon  *Daemon
	client  *dash.Client
	benchID string
}

func (l benchLink) key(ctx context.Context) (string, error) {
	current, err := l.daemon.loadPairedBench(ctx)
	if err != nil {
		return "", err
	}
	return current.key, nil
}

func (l benchLink) ReportInfo(ctx context.Context, message standards.BenchInfoV1) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportInfo(ctx, l.benchID, key, message)
}

func (l benchLink) ReportMetrics(ctx context.Context, message standards.BenchMetricsV1) (dash.MetricsOutcome, error) {
	key, err := l.key(ctx)
	if err != nil {
		return "", err
	}
	return l.client.ReportMetrics(ctx, l.benchID, key, message)
}

func (l benchLink) ReportProcesses(ctx context.Context, message standards.BenchProcessesV1) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportProcesses(ctx, l.benchID, key, message)
}

func (l benchLink) ReportHarnesses(ctx context.Context, message standards.BenchHarnessesV1) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportHarnesses(ctx, l.benchID, key, message)
}

func (l benchLink) FetchConfig(ctx context.Context, etag string) (dash.ConfigAnswer, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.ConfigAnswer{}, err
	}
	return l.client.FetchBenchConfigIfChanged(ctx, l.benchID, key, l.daemon.OS, etag)
}

func (l benchLink) FetchCommands(ctx context.Context) (dash.CommandBatch, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.CommandBatch{}, err
	}
	return l.client.FetchCommands(ctx, l.benchID, key)
}

func (l benchLink) FetchTasks(ctx context.Context) (dash.TaskOffers, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.TaskOffers{}, err
	}
	return l.client.FetchTasks(ctx, l.benchID, key)
}

func (l benchLink) ClaimTask(ctx context.Context, taskID string) (standards.TaskAssignedV1, error) {
	key, err := l.key(ctx)
	if err != nil {
		return standards.TaskAssignedV1{}, err
	}
	return l.client.ClaimTask(ctx, l.benchID, key, taskID)
}

func (l benchLink) RenewTaskLease(ctx context.Context, taskID, claimID string) (dash.TaskLease, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.TaskLease{}, err
	}
	return l.client.RenewTaskLease(ctx, l.benchID, key, taskID, claimID)
}

func (l benchLink) RunCredentials(ctx context.Context, taskID, claimID string) (dash.RunCredentials, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.RunCredentials{}, err
	}
	return l.client.RunCredentials(ctx, l.benchID, key, taskID, claimID)
}

func (l benchLink) ReportTaskUpdate(ctx context.Context, message standards.TaskUpdateV1) (dash.TaskLease, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.TaskLease{}, err
	}
	return l.client.ReportTaskUpdate(ctx, l.benchID, key, message)
}

func (l benchLink) ReportTaskResult(ctx context.Context, message standards.TaskResultV1) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportTaskResult(ctx, l.benchID, key, message)
}

func (l benchLink) FetchChatMessages(ctx context.Context, taskID, claimID string, take dash.MessageTake) (dash.ChatMessages, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.ChatMessages{}, err
	}
	return l.client.FetchChatMessages(ctx, l.benchID, key, taskID, claimID, take)
}

func (l benchLink) AckChatMessages(ctx context.Context, taskID, claimID string, messageIDs []string) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.AckChatMessages(ctx, l.benchID, key, taskID, claimID, messageIDs)
}

func (l benchLink) ReportTranscript(ctx context.Context, taskID, claimID string, entries []dash.TranscriptEntry) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportTranscript(ctx, l.benchID, key, taskID, claimID, entries)
}

func (l benchLink) ReportDeltas(ctx context.Context, taskID, claimID, text string) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportDeltas(ctx, l.benchID, key, taskID, claimID, text)
}

func (l benchLink) ReportSessionOptions(ctx context.Context, taskID, claimID string, options dash.SessionOptions) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportSessionOptions(ctx, l.benchID, key, taskID, claimID, options)
}

func (l benchLink) FetchTaskImage(ctx context.Context, taskID, claimID, sha256 string) (dash.TaskImage, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.TaskImage{}, err
	}
	return l.client.FetchTaskImage(ctx, l.benchID, key, taskID, claimID, sha256)
}

func (l benchLink) reporter() string { return l.daemon.reporterName(l.benchID) }

func (l benchLink) FetchInbox(ctx context.Context) (dash.InboxBatch, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.InboxBatch{}, err
	}
	return l.client.FetchInbox(ctx, l.reporter(), key)
}

func (l benchLink) AckInbox(ctx context.Context, ids []string) (dash.InboxAck, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.InboxAck{}, err
	}
	return l.client.AckInbox(ctx, l.reporter(), key, ids)
}

func (l benchLink) FetchStops(ctx context.Context) ([]standards.AgentStopV1, error) {
	key, err := l.key(ctx)
	if err != nil {
		return nil, err
	}
	return l.client.FetchStops(ctx, l.reporter(), key)
}

func (l benchLink) AckStops(ctx context.Context, stopIDs []string) (dash.StopAck, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.StopAck{}, err
	}
	return l.client.AckStops(ctx, l.reporter(), key, stopIDs)
}

func (l benchLink) FetchPresence(ctx context.Context, etag string) (dash.Presence, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.Presence{}, err
	}
	return l.client.FetchPresence(ctx, l.reporter(), key, etag)
}

func (l benchLink) FetchMissionMemory(ctx context.Context, repository, kind, id, etag string) (dash.MissionMemory, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.MissionMemory{}, err
	}
	return l.client.FetchMissionMemory(ctx, l.reporter(), key, repository, kind, id, etag)
}

func (l benchLink) ReportResult(ctx context.Context, message standards.BenchCommandResultV2) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportCommandResult(ctx, l.benchID, key, message)
}
