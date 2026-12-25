package tasks

import "github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"

// noteControl writes what the owner asked of the mission to the runner, and
// keeps it for the next poll when the runner's queue is full, because Dash
// tells it once. A later ask replaces one still unwritten, except a stop, which
// nothing takes back.
func (p *messagePump) noteControl(asked dash.MissionControl) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if asked != "" && p.control != dash.ControlStop {
		p.control = asked
	}
	if p.control == "" {
		return
	}
	if err := p.runner.send(controlLine{Type: p.control}); err != nil {
		p.relay.say("could not write the %s, will try again: %v", p.control, err)
		return
	}
	p.control = ""
}
