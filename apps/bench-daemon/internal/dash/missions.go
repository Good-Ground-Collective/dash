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

// ReportMission sends one mission.status envelope to Dash's mission route for
// reporterName. Dash answers 200 both when it keeps the report and when it
// already holds an equal or newer one, and both count as delivered. It returns
// ErrKeyRejected when Dash refuses the key, and a *StatusError for any other
// answer, such as 422 for a snapshot Dash will not read.
func (c *Client) ReportMission(ctx context.Context, reporterName, key string, envelope standards.MissionStatusV1) error {
	target := c.base.JoinPath("api/agents", reporterName, "missions")

	body, err := json.Marshal(envelope)
	if err != nil {
		return fmt.Errorf("encode mission status: %w", err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode == http.StatusUnauthorized || response.StatusCode == http.StatusForbidden {
		return ErrKeyRejected
	}
	if response.StatusCode != http.StatusOK {
		return &StatusError{Path: target.Path, Status: response.StatusCode}
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, maxAnswerBytes))
	return nil
}
