package tasks

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/dash"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// flightRulesConfig names the file flight-rules reads in place of a
	// repository's flight-rules.local.md.
	flightRulesConfig = "FLIGHT_RULES_CONFIG"

	flightRulesConfigFolder = "mission-config"
	flightRulesConfigName   = "flight-rules.local.md"
	flightRulesConfigMode   = 0o600
)

var errNoFlightRules = errors.New("flight-rules was not found on this bench, so it cannot run a mission")

// flightRulesRun is what one runner life works with when it is given a
// flight-rules config: that config, and where flight-rules is. A mission is
// given one, and so is a run with a Jira login. It is nil for any other run.
type flightRulesRun struct {
	configPath string
	// programDir is empty when the bench has no flight-rules.
	programDir string
}

// newFlightRulesRun writes the config of a runner life in a folder of its own
// under the state folder, so that a life ending late cannot remove the config of
// the life that follows it. jira is nil for a run with no Jira login. It answers
// nil for a task that is not a mission and has no Jira login.
func newFlightRulesRun(task standards.TaskAssignedV1Payload, jira *dash.JiraCredential, environment Environment) (*flightRulesRun, error) {
	if task.Mission == nil && jira == nil {
		return nil, nil
	}
	stateDir := environment.DashStateDir
	if !filepath.IsAbs(stateDir) || !taskFolderName.MatchString(task.TaskID) {
		return nil, fmt.Errorf("no folder for the flight-rules config of task %q under %q", task.TaskID, stateDir)
	}

	root := filepath.Join(stateDir, flightRulesConfigFolder)
	if err := os.MkdirAll(root, 0o700); err != nil {
		return nil, fmt.Errorf("write the flight-rules config: %w", err)
	}
	folder, err := os.MkdirTemp(root, task.TaskID+"-*")
	if err != nil {
		return nil, fmt.Errorf("write the flight-rules config: %w", err)
	}

	run := &flightRulesRun{configPath: filepath.Join(folder, flightRulesConfigName)}
	if environment.FlightRulesPath != "" {
		run.programDir = filepath.Dir(environment.FlightRulesPath)
	}
	content := flightRulesSettings(task.Mission, jira)
	if err := atomicfile.Write(run.configPath, []byte(content), flightRulesConfigMode); err != nil {
		return nil, errors.Join(fmt.Errorf("write the flight-rules config: %w", err), run.remove())
	}
	return run, nil
}

// flightRulesSettings is the front matter of a run's config. The Jira values are
// quoted, so that flight-rules reads each as a string; dash answers only plain
// characters in them, none of which ends a quoted value.
func flightRulesSettings(mission *standards.TaskAssignedV1PayloadMission, jira *dash.JiraCredential) string {
	var settings strings.Builder
	settings.WriteString("---\n")
	if mission != nil {
		fmt.Fprintf(&settings, "maxTicketsInFlight: %d\n", mission.TicketsInFlight)
	}
	if jira != nil {
		settings.WriteString("tracker: jira\n")
		for _, setting := range []struct{ key, value string }{
			{"jiraHost", jira.Site},
			{"jiraCloudId", jira.CloudID},
			{"jiraProject", jira.Project},
			{"jpdProject", jira.DiscoveryProject},
			{"repo", jira.Repository},
		} {
			if setting.value != "" {
				fmt.Fprintf(&settings, "%s: \"%s\"\n", setting.key, setting.value)
			}
		}
	}
	settings.WriteString("---\n")
	return settings.String()
}

// environment answers the variables that point flight-rules at the run's config.
func (r *flightRulesRun) environment() []string {
	if r == nil {
		return nil
	}
	return []string{flightRulesConfig + "=" + r.configPath}
}

// toolDirs answers a copy of dirs that, for a run with a config, also holds the
// folder of the bench's flight-rules, which the runner runs by name.
func (r *flightRulesRun) toolDirs(dirs []string) []string {
	all := slices.Clone(dirs)
	if r != nil && r.programDir != "" && !slices.Contains(all, r.programDir) {
		all = append(all, r.programDir)
	}
	return all
}

func (r *flightRulesRun) remove() error {
	if r == nil {
		return nil
	}
	if err := os.RemoveAll(filepath.Dir(r.configPath)); err != nil {
		return fmt.Errorf("remove the flight-rules config: %w", err)
	}
	return nil
}

func (s *Supervisor) releaseFlightRules(taskID string, rules *flightRulesRun) {
	if err := rules.remove(); err != nil {
		s.say("task %s: %v", taskID, err)
	}
}

// removeFlightRulesConfigs deletes every flight-rules config under stateDir, so
// it is only for when no run is live.
func removeFlightRulesConfigs(stateDir string) error {
	if !filepath.IsAbs(stateDir) {
		return nil
	}
	if err := os.RemoveAll(filepath.Join(stateDir, flightRulesConfigFolder)); err != nil {
		return fmt.Errorf("remove the flight-rules configs: %w", err)
	}
	return nil
}
