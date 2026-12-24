package tasks

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/atomicfile"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const (
	// flightRulesConfig names the file flight-rules reads in place of a
	// repository's flight-rules.local.md.
	flightRulesConfig = "FLIGHT_RULES_CONFIG"

	missionConfigFolder = "mission-config"
	missionConfigName   = "flight-rules.local.md"
	missionConfigMode   = 0o600
)

var errNoFlightRules = errors.New("flight-rules was not found on this bench, so it cannot run a mission")

// missionRun is what one runner life of a mission works with: the config that
// tells flight-rules how many tickets to work on at once, and where
// flight-rules is. A nil missionRun is a task that is not a mission.
type missionRun struct {
	configPath string
	programDir string
}

// newMissionRun writes the config of a mission's runner life in a folder of its
// own under the state folder, so that a life ending late cannot remove the config
// of the life that follows it. It answers nil for a task that is not a mission.
func newMissionRun(task standards.TaskAssignedV1Payload, environment Environment) (*missionRun, error) {
	if task.Mission == nil {
		return nil, nil
	}
	stateDir := environment.DashStateDir
	if !filepath.IsAbs(stateDir) || !taskFolderName.MatchString(task.TaskID) {
		return nil, fmt.Errorf("no folder for the mission config of task %q under %q", task.TaskID, stateDir)
	}

	root := filepath.Join(stateDir, missionConfigFolder)
	if err := os.MkdirAll(root, 0o700); err != nil {
		return nil, fmt.Errorf("write the mission config: %w", err)
	}
	folder, err := os.MkdirTemp(root, task.TaskID+"-*")
	if err != nil {
		return nil, fmt.Errorf("write the mission config: %w", err)
	}

	run := &missionRun{
		configPath: filepath.Join(folder, missionConfigName),
		programDir: filepath.Dir(environment.FlightRulesPath),
	}
	content := fmt.Sprintf("---\nmaxTicketsInFlight: %d\n---\n", task.Mission.TicketsInFlight)
	if err := atomicfile.Write(run.configPath, []byte(content), missionConfigMode); err != nil {
		return nil, errors.Join(fmt.Errorf("write the mission config: %w", err), run.remove())
	}
	return run, nil
}

// environment answers the variables that point flight-rules at the mission's config.
func (m *missionRun) environment() []string {
	if m == nil {
		return nil
	}
	return []string{flightRulesConfig + "=" + m.configPath}
}

// toolDirs answers a copy of dirs that, for a mission, also holds the folder of
// flight-rules, which the runner runs by name.
func (m *missionRun) toolDirs(dirs []string) []string {
	all := slices.Clone(dirs)
	if m != nil && !slices.Contains(all, m.programDir) {
		all = append(all, m.programDir)
	}
	return all
}

func (m *missionRun) remove() error {
	if m == nil {
		return nil
	}
	if err := os.RemoveAll(filepath.Dir(m.configPath)); err != nil {
		return fmt.Errorf("remove the mission config: %w", err)
	}
	return nil
}

func (s *Supervisor) releaseMission(taskID string, mission *missionRun) {
	if err := mission.remove(); err != nil {
		s.say("task %s: %v", taskID, err)
	}
}

// removeMissionConfigs deletes every mission config under stateDir, so it is
// only for when no run is live.
func removeMissionConfigs(stateDir string) error {
	if !filepath.IsAbs(stateDir) {
		return nil
	}
	if err := os.RemoveAll(filepath.Join(stateDir, missionConfigFolder)); err != nil {
		return fmt.Errorf("remove the mission configs: %w", err)
	}
	return nil
}
