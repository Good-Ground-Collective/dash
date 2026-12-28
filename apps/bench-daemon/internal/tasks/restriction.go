package tasks

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/harness"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// restrictedProtocolVersion is the protocol of a start line with a
	// restriction. A runner that does not know the restriction refuses the line,
	// and so never starts Claude without it.
	restrictedProtocolVersion = 2

	defaultRestrictionWait = time.Minute

	heartbeatsServerPrefix = "plugin:dash-heartbeats:"

	messageUnconfirmed = "the runner did not confirm the restriction"
)

// startRestriction is what a run started by someone other than the bench's
// pairer must be kept from: the pairer's plugins and MCP servers, which carry
// the pairer's own connector credentials.
type startRestriction struct {
	DisablePlugins []string `json:"disablePlugins"`
	// OnlyMCPServers are the only MCP servers the run loads.
	OnlyMCPServers map[string]harness.MCPServer `json:"onlyMcpServers"`
}

// restrictionAppliedLine is the runner's account of the restriction it started
// Claude with.
type restrictionAppliedLine struct {
	DisabledPlugins []string `json:"disabledPlugins"`
	MCPServers      []string `json:"mcpServers"`
}

// restricted is the start line with the restriction, or the line as it is when
// there is none.
func (l startLine) restricted(restriction *startRestriction) startLine {
	if restriction != nil {
		l.Protocol = restrictedProtocolVersion
		l.Restriction = restriction
	}
	return l
}

// pluginsToTurnOff answers the plugins the bench has on in dir that the run is
// not to keep, and every plugin that is on. whose names the run in the errors.
func (s *Supervisor) pluginsToTurnOff(ctx context.Context, environment Environment, dir, whose string, keep func(id string) bool) (disabled []string, enabled []harness.EnabledPlugin, err error) {
	enabled, err = s.Plugins.Enabled(ctx, environment.ClaudePath, dir, environment.ToolDirs)
	if err != nil {
		return nil, nil, fmt.Errorf("find the plugins to turn off for %s: %w", whose, err)
	}

	disabled = []string{}
	for _, plugin := range enabled {
		if !keep(plugin.ID) {
			disabled = append(disabled, plugin.ID)
		}
	}
	if len(disabled) > maxAgentPlugins {
		return nil, nil, fmt.Errorf("this bench has %d plugins to turn off for %s, and a run can turn off %d", len(disabled), whose, maxAgentPlugins)
	}
	return disabled, enabled, nil
}

// describeRestriction is the start line's restriction of a run: every plugin
// the bench has on in dir is turned off save the one Dash follows the run by,
// and that plugin's MCP servers are the only ones the run loads.
func (s *Supervisor) describeRestriction(ctx context.Context, environment Environment, dir string) (*startRestriction, error) {
	disabled, enabled, err := s.pluginsToTurnOff(ctx, environment, dir, "the restricted run", func(id string) bool {
		return id == harness.HeartbeatsPlugin
	})
	if err != nil {
		return nil, err
	}

	servers := map[string]harness.MCPServer{}
	for _, plugin := range enabled {
		if plugin.ID != harness.HeartbeatsPlugin {
			continue
		}
		if plugin.MCPServersErr != nil {
			return nil, plugin.MCPServersErr
		}
		for name, server := range plugin.MCPServers {
			servers[heartbeatsServerPrefix+name] = server
		}
	}
	return &startRestriction{DisablePlugins: disabled, OnlyMCPServers: servers}, nil
}

// confirmedBy says whether the runner applied exactly what was asked.
func (r *startRestriction) confirmedBy(line restrictionAppliedLine) bool {
	servers := make([]string, 0, len(r.OnlyMCPServers))
	for name := range r.OnlyMCPServers {
		servers = append(servers, name)
	}
	return sameSet(r.DisablePlugins, line.DisabledPlugins) && sameSet(servers, line.MCPServers)
}

func sameSet(a, b []string) bool {
	unique := func(values []string) []string {
		return slices.Compact(slices.Sorted(slices.Values(values)))
	}
	return slices.Equal(unique(a), unique(b))
}

// restrictionCheck holds a restricted run's runner to its confirmation. The
// zero value is a run with nothing to confirm.
type restrictionCheck struct {
	// asked is nil once the runner has confirmed, and for a run with no
	// restriction.
	asked     *startRestriction
	confirmed func()
	deadline  *time.Timer
	// refused says the run failed because the runner did not confirm, and errors
	// what the runner reported instead.
	refused bool
	errors  []string
}

// pending says the runner still has to confirm, so nothing it writes counts.
func (c *restrictionCheck) pending() bool { return c.asked != nil }

// overdue fires when the runner has had as long as it gets to confirm.
func (c *restrictionCheck) overdue() <-chan time.Time {
	if !c.pending() || c.deadline == nil {
		return nil
	}
	return c.deadline.C
}

// awaitRestriction calls confirmed once the runner has confirmed the
// restriction, and at once for a run with none. Until then the runner is given
// none of what confirmed starts.
func (t *taskRun) awaitRestriction(restriction *startRestriction, confirmed func()) {
	if restriction == nil {
		confirmed()
		return
	}
	t.restriction = restrictionCheck{
		asked:     restriction,
		confirmed: confirmed,
		deadline:  time.NewTimer(t.supervisor.restrictionWait()),
	}
}

// checkRestriction reads a line of a runner that has not confirmed yet. The
// confirmation may only follow ready. Anything else fails the run, unless the
// daemon is already stopping it, when the line is dropped.
func (t *taskRun) checkRestriction(runner runnerProcess, event lineEvent) {
	if t.restriction.refused || t.stopping {
		return
	}
	if event.err != nil {
		t.supervisor.say("task %s: %v", t.assigned.TaskID, event.err)
		t.refuseRestriction(runner)
		return
	}

	switch line := event.line.(type) {
	case readyLine:
	case restrictionAppliedLine:
		if !t.restriction.asked.confirmedBy(line) {
			t.refuseRestriction(runner)
			return
		}
		t.restriction.asked = nil
		t.restriction.deadline.Stop()
		t.restriction.confirmed()
	case resultLine:
		t.restriction.errors = line.Errors
		t.refuseRestriction(runner)
	default:
		t.refuseRestriction(runner)
	}
}

// refuseRestriction fails the run and kills its runner at once, with no time to
// wind down, since it may be running with what the run must not have. A run the
// daemon is already stopping keeps the outcome it has.
func (t *taskRun) refuseRestriction(runner runnerProcess) {
	if t.restriction.refused || t.stopping {
		return
	}
	t.restriction.refused = true
	t.stopping = true
	t.supervisor.say("task %s: %s, killing it", t.assigned.TaskID, messageUnconfirmed)
	t.killRunner(runner)
}

// unconfirmedFailure is the failure of a run whose runner did not confirm the
// restriction, with what the runner said about why.
func (t *taskRun) unconfirmedFailure(runner runnerProcess) *standards.TaskResultV1PayloadFailure {
	said := strings.Join(t.restriction.errors, "; ")
	if said == "" {
		said = runner.pipes().stderr.String()
	}
	message := messageUnconfirmed
	if said != "" {
		message += ": " + said
	}
	return &standards.TaskResultV1PayloadFailure{Code: codeRunnerError, Message: t.redacted(message)}
}

func (s *Supervisor) restrictionWait() time.Duration {
	return cmp.Or(s.RestrictionWait, defaultRestrictionWait)
}
