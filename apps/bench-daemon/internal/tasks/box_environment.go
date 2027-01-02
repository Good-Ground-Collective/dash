package tasks

import (
	"path"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

// Places in a boxed run's container, which the base image or the run's mounts
// give it.
const (
	boxHome         = "/opt/dash/home"
	boxClaude       = "/usr/local/bin/claude"
	boxClaudeConfig = sandbox.HooksMount + "/claude"
	boxGHConfig     = sandbox.HooksMount + "/gh"
	boxTokenFile    = sandbox.TokenMount + "/" + tokenFileName
	boxJiraToken    = sandbox.TokenMount + "/" + jiraTokenFileName
)

// boxEnvironment is every variable a boxed runner is given besides the image's
// own. Nothing of the daemon's environment is in it, and every path is one of
// the container.
func boxEnvironment(taskID string, identity *runIdentity, rules *flightRulesRun) []string {
	env := []string{
		"HOME=" + boxHome,
		"CLAUDE_CONFIG_DIR=" + boxClaudeConfig,
		"AGENTIC_STATE_DIR=" + sandbox.MailboxMount,
		"DASH_STATE_DIR=" + sandbox.HooksMount,
		"DASH_TASK_ID=" + taskID,
		sandboxVariable + "=" + sandboxContainer,
		"DASH_CLAUDE_PATH=" + boxClaude,
		"npm_config_store_dir=" + sandbox.StoreMount,
		"pnpm_config_store_dir=" + sandbox.StoreMount,
	}
	if rules != nil {
		env = append(env, flightRulesConfig+"="+path.Join(sandbox.MissionMount, flightRulesConfigName))
	}
	return append(env, identity.environmentAt(boxGHConfig, boxTokenFile, boxJiraToken)...)
}
