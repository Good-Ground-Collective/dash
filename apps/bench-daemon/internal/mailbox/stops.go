package mailbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// pollAnswersAndStops runs both mailbox polls on the answers' cadence. One
// failing does not keep the other from running; the Poller backs off on
// either's error and slows on a rejected key from either.
func (p *Poller) pollAnswersAndStops(ctx context.Context) error {
	return errors.Join(p.pollAnswers(ctx), p.pollStops(ctx))
}

// pollStops fetches the stop requests Dash holds, writes each into its
// session's inbox as <envelope id>.stop.json and acknowledges the ones now
// safely there, as the hooks' relay does. It keeps no state: Dash hands a stop
// over until it is acknowledged, so one fetched again after a crash finds its
// file and is only acknowledged. A stop's content is data, written as it came
// and never acted on.
//
// A stop for a session with no mailbox folder here is neither written nor
// acknowledged, since another machine may own the session. A file that cannot
// be written, or a folder or file that cannot be checked for any reason but
// not existing, is logged and left unacknowledged so the stop comes back on
// the next poll. Only a failed fetch or acknowledgement is returned.
func (p *Poller) pollStops(ctx context.Context) error {
	stops, err := p.Link.FetchStops(ctx)
	if err != nil {
		return err
	}

	var written []string
	for _, stop := range stops {
		delivered, err := p.deliverStop(stop)
		if err != nil {
			p.logRelay("could not write the stop request %s, will try again: %v", stop.ID, err)
			continue
		}
		if delivered {
			written = append(written, stop.ID)
		}
	}

	for chunk := range slices.Chunk(written, maxAcknowledged) {
		if _, err := p.Link.AckStops(ctx, chunk); err != nil {
			return err
		}
	}
	return nil
}

// deliverStop is true when the stop's file is in its session's inbox, written
// now or already there, and false with no error when the session has no
// mailbox folder here.
func (p *Poller) deliverStop(stop standards.AgentStopV1) (bool, error) {
	session, err := standards.SessionDirectory(p.Root, stop.Payload.SessionID)
	if err != nil {
		return false, err
	}
	file, err := standards.StopFile(session, stop.ID)
	if err != nil {
		return false, err
	}

	present, err := exists(session)
	if err != nil {
		return false, fmt.Errorf("check the session folder: %w", err)
	}
	if !present {
		return false, nil
	}

	written, err := exists(file)
	if err != nil {
		return false, fmt.Errorf("check the stop file: %w", err)
	}
	if written {
		return true, nil
	}

	content, err := json.Marshal(stop)
	if err != nil {
		return false, fmt.Errorf("encode the stop: %w", err)
	}
	if err := atomicfile.Write(file, content, answerMode); err != nil {
		return false, err
	}
	return true, nil
}
