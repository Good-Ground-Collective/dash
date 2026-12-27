package docker

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
)

const maxProgressLineBytes = 8 << 20

// Progress is one step of a pull or a build. BuildKit sends a build's steps in
// an encoded form this package does not read, which arrive with only an ID.
type Progress struct {
	ID      string
	Status  string
	Current int64
	Total   int64
}

// progressLine is one line of the stream the engine answers a pull or a build
// with.
type progressLine struct {
	ID             string `json:"id"`
	Status         string `json:"status"`
	ProgressDetail struct {
		Current int64 `json:"current"`
		Total   int64 `json:"total"`
	} `json:"progressDetail"`
	// Aux is a string or an object, depending on ID.
	Aux         json.RawMessage `json:"aux"`
	Error       string          `json:"error"`
	ErrorDetail struct {
		Message string `json:"message"`
	} `json:"errorDetail"`
}

// follow makes a call that answers with a stream of lines, giving each to read
// and to progress. The engine reports a failure inside the stream of an accepted
// call, and a stream can be cut short, so follow succeeds only when the stream
// ends with no error and finished answers true.
func (c *Client) follow(ctx context.Context, r request, progress func(Progress), read func(progressLine), finished func() bool) error {
	response, err := c.send(ctx, r)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()

	lines := bufio.NewScanner(response.Body)
	lines.Buffer(nil, maxProgressLineBytes)
	for lines.Scan() {
		if len(lines.Bytes()) == 0 {
			continue
		}
		var line progressLine
		if err := json.Unmarshal(lines.Bytes(), &line); err != nil {
			return r.cutShort(ctx)
		}
		if said := line.ErrorDetail.Message; said != "" || line.Error != "" {
			if said == "" {
				said = line.Error
			}
			return r.failure(newScrubber(r.secrets).message(said))
		}
		read(line)
		if progress != nil {
			progress(Progress{ID: line.ID, Status: line.Status, Current: line.ProgressDetail.Current, Total: line.ProgressDetail.Total})
		}
	}

	switch err := lines.Err(); {
	case errors.Is(err, bufio.ErrTooLong):
		return r.failure("the engine sent a line that is too long")
	case err != nil || !finished():
		return r.cutShort(ctx)
	default:
		return nil
	}
}

func (r request) cutShort(ctx context.Context) *Error {
	if ctx.Err() != nil {
		return r.transportFailure(ctx, ctx.Err())
	}
	return r.failure("the engine's answer ended before the work finished", ErrUnavailable, io.ErrUnexpectedEOF)
}
