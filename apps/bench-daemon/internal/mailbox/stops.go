package mailbox

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// pollInboxAndStops runs both mailbox polls on the inbox's cadence. One
// failing does not keep the other from running; the Poller backs off on
// either's error and slows on a rejected key from either.
func (p *Poller) pollInboxAndStops(ctx context.Context) error {
	return errors.Join(p.pollInbox(ctx), p.pollStops(ctx))
}

// pollStops fetches the stop requests Dash holds, writes each into its
// session's inbox as <envelope id>.stop.json and acknowledges the ones now
// safely there, as the hooks' relay does. It keeps no state: Dash hands a stop
// over until it is acknowledged, so one fetched again after a crash finds its
// file and is only acknowledged. A stop's content is data, written as it came
// and never acted on.
//
// A stop for a session with no mailbox folder here is neither written nor
// acknowledged, since another machine may own the session. When the session
// belonged to a task run here that has ended, the stop is dropped, logged and
// acknowledged, since nobody is left to take it. A file that cannot be written,
// or a folder or file that cannot be checked for any reason but not existing,
// is logged and left unacknowledged so the stop comes back on the next poll.
// Only a failed fetch or acknowledgement is returned.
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

// deliverStop is true when the stop is dealt with: its file is in its
// session's inbox, written now or already there, or its session belonged to a
// task run that has ended. It is false with no error when no mailbox here holds
// the session.
func (p *Poller) deliverStop(stop standards.AgentStopV1) (bool, error) {
	targets, release, findErr := p.holders(stop.Payload.SessionID)
	defer release()
	if len(targets) == 0 && findErr == nil {
		return p.dropStopOfEndedRun(stop)
	}

	content, err := json.Marshal(stop)
	if err != nil {
		return false, fmt.Errorf("encode the stop: %w", err)
	}
	failures := []error{findErr}
	for _, target := range targets {
		file, err := standards.StopFile(target.session, stop.ID)
		if err != nil {
			return false, err
		}
		if err := target.put(file, content, false); err != nil {
			failures = append(failures, err)
		}
	}
	if err := errors.Join(failures...); err != nil {
		return false, err
	}
	return true, nil
}

func (p *Poller) dropStopOfEndedRun(stop standards.AgentStopV1) (bool, error) {
	if p.Runs == nil {
		return false, nil
	}
	ended, err := p.Runs.Ended(stop.Payload.SessionID)
	if err != nil || !ended {
		return false, err
	}
	p.logRelay("dropped the stop request %s: the task run of session %s has ended", stop.ID, stop.Payload.SessionID)
	return true, nil
}
