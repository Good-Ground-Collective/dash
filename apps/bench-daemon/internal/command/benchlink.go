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

func (l benchLink) reporter() string { return l.daemon.reporterName(l.benchID) }

func (l benchLink) FetchAnswers(ctx context.Context) (dash.AnswerBatch, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.AnswerBatch{}, err
	}
	return l.client.FetchAnswers(ctx, l.reporter(), key)
}

func (l benchLink) AckAnswers(ctx context.Context, questionIDs []string) (dash.AnswerAck, error) {
	key, err := l.key(ctx)
	if err != nil {
		return dash.AnswerAck{}, err
	}
	return l.client.AckAnswers(ctx, l.reporter(), key, questionIDs)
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

func (l benchLink) ReportResult(ctx context.Context, message standards.BenchCommandResultV2) error {
	key, err := l.key(ctx)
	if err != nil {
		return err
	}
	return l.client.ReportCommandResult(ctx, l.benchID, key, message)
}
