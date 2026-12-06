package dash

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
)

// ArtifactRefusedError means Dash will never take this content, however often
// it is sent: Issue is `too-large`, `hash-mismatch` or `unsupported-media-type`
// and Message says why in Dash's words.
type ArtifactRefusedError struct {
	Issue   string
	Message string
}

// Error names the issue and Dash's message.
func (e *ArtifactRefusedError) Error() string {
	return fmt.Sprintf("Dash refused the artifact content as %s: %s", e.Issue, e.Message)
}

// HasArtifact asks Dash whether it holds the content with this sha256 for
// reporterName, so the sender can skip uploading it. It returns ErrKeyRejected
// when Dash refuses the key.
func (c *Client) HasArtifact(ctx context.Context, reporterName, key, sha256 string) (bool, error) {
	target := c.base.JoinPath("api/agents", reporterName, "artifacts", sha256)

	request, err := http.NewRequestWithContext(ctx, http.MethodHead, target.String(), nil)
	if err != nil {
		return false, fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)

	response, err := c.http.Do(request)
	if err != nil {
		return false, fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	switch response.StatusCode {
	case http.StatusOK:
		return true, nil
	case http.StatusNotFound:
		return false, nil
	case http.StatusUnauthorized, http.StatusForbidden:
		return false, ErrKeyRejected
	default:
		return false, &StatusError{Path: target.Path, Status: response.StatusCode}
	}
}

// UploadArtifact puts the content, whose sha256 is the lowercase hex digest
// sha256, where Dash keeps it for reporterName, so an envelope that names it
// can be sent. Content Dash already holds is not an error. It returns
// ErrKeyRejected when Dash refuses the key and an *ArtifactRefusedError when
// Dash will never take the content; any other error is worth trying again.
func (c *Client) UploadArtifact(ctx context.Context, reporterName, key, sha256, mediaType string, content []byte) error {
	target := c.base.JoinPath("api/agents", reporterName, "artifacts", sha256)

	request, err := http.NewRequestWithContext(ctx, http.MethodPut, target.String(), bytes.NewReader(content))
	if err != nil {
		return fmt.Errorf("build request: %w", err)
	}
	request.Header.Set("Authorization", "Bearer "+key)
	request.Header.Set("Content-Type", "application/octet-stream")
	request.Header.Set("X-Artifact-Media-Type", mediaType)
	request.Header.Set("Accept", "application/json")

	response, err := c.http.Do(request)
	if err != nil {
		return fmt.Errorf("reach Dash: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	switch response.StatusCode {
	case http.StatusOK, http.StatusCreated:
		return nil
	case http.StatusUnauthorized, http.StatusForbidden:
		return ErrKeyRejected
	case http.StatusRequestEntityTooLarge:
		return &ArtifactRefusedError{Issue: "too-large", Message: "The content is over the size Dash takes."}
	case http.StatusUnprocessableEntity:
		return readRefusal(response)
	default:
		return &StatusError{Path: target.Path, Status: response.StatusCode}
	}
}

func readRefusal(response *http.Response) error {
	var refusal struct {
		Issue   string `json:"issue"`
		Message string `json:"message"`
	}
	err := json.NewDecoder(io.LimitReader(response.Body, maxAnswerBytes)).Decode(&refusal)
	if err != nil || refusal.Issue == "" {
		return errors.Join(ErrUnreadableAnswer, &StatusError{Path: response.Request.URL.Path, Status: response.StatusCode})
	}
	return &ArtifactRefusedError{Issue: refusal.Issue, Message: refusal.Message}
}
