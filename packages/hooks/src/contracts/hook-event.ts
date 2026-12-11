/** The `dash-hooks` subcommand for each hook event it handles, from Claude Code or Codex. */
export const hookCommands = {
  'session-start': 'SessionStart',
  'session-end': 'SessionEnd',
  'user-prompt-submit': 'UserPromptSubmit',
  'pre-tool-use': 'PreToolUse',
  'post-tool-use': 'PostToolUse',
  'post-tool-use-failure': 'PostToolUseFailure',
  notification: 'Notification',
  'permission-request': 'PermissionRequest',
  stop: 'Stop',
  'stop-failure': 'StopFailure',
  'subagent-start': 'SubagentStart',
  'subagent-stop': 'SubagentStop',
} as const;

export type HookCommand = keyof typeof hookCommands;

export type HookEvent = (typeof hookCommands)[HookCommand];
