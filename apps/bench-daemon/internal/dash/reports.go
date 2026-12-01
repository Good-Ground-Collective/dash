package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// MetricsOutcome is what Dash did with a metrics sample it accepted.
type MetricsOutcome string

// Outcomes Dash reports for a metrics sample. All of them mean the sender can
// move past the sample: Expired means it was too old for Dash to keep.
const (
	MetricsCreated   MetricsOutcome = "created"
	MetricsDuplicate MetricsOutcome = "duplicate"
	MetricsExpired   MetricsOutcome = "expired"
)

// ReportInfo tells Dash what the bench is. It returns ErrKeyRejected when Dash
// refuses the key, and any other error when the message was not taken.
func (c *Client) ReportInfo(ctx context.Context, benchID, key string, message standards.BenchInfoV1) error {
	_, err := c.report(ctx, benchID, "info", key, message)
	return err
}

// ReportProcesses tells Dash how the watched processes are doing.
func (c *Client) ReportProcesses(ctx context.Context, benchID, key string, message standards.BenchProcessesV1) error {
	_, err := c.report(ctx, benchID, "processes", key, message)
	return err
}

// ReportHarnesses tells Dash which harnesses the bench has.
func (c *Client) ReportHarnesses(ctx context.Context, benchID, key string, message standards.BenchHarnessesV1) error {
	_, err := c.report(ctx, benchID, "harnesses", key, message)
	return err
}

// ReportMetrics sends one resource sample and says what Dash did with it.
func (c *Client) ReportMetrics(ctx context.Context, benchID, key string, message standards.BenchMetricsV1) (MetricsOutcome, error) {
	answer, err := c.report(ctx, benchID, "metrics", key, message)
	if err != nil {
		return "", err
	}

	var receipt struct {
		Outcome MetricsOutcome `json:"outcome"`
	}
	if err := json.Unmarshal(answer, &receipt); err != nil {
		return "", fmt.Errorf("read the metrics receipt: %w", err)
	}
	switch receipt.Outcome {
	case MetricsCreated, MetricsDuplicate, MetricsExpired:
		return receipt.Outcome, nil
	default:
		return "", fmt.Errorf("read the metrics receipt: unknown outcome %q", receipt.Outcome)
	}
}

func (c *Client) report(ctx context.Context, benchID, route, key string, message any) ([]byte, error) {
	target := c.base.JoinPath("api/benches", benchID, route)

	body, err := json.Marshal(message)
	if err != nil {
		return nil, fmt.Errorf("encode %s: %w", route, err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return nil, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		return nil, ErrKeyRejected
	}
	if response.StatusCode != http.StatusOK && response.StatusCode != http.StatusCreated {
		return nil, &StatusError{Path: target.Path, Status: response.StatusCode}
	}

	answer, err := io.ReadAll(io.LimitReader(response.Body, maxAnswerBytes))
	if err != nil {
		return nil, fmt.Errorf("read Dash's answer to %s: %w", route, err)
	}
	return answer, nil
}
