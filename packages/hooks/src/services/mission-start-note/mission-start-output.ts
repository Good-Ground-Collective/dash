/** What the hook prints so Claude Code adds the mission's notes to the context of the turn. */
export interface MissionStartOutput {
  hookSpecificOutput: {
    hookEventName: 'PostToolUse';
    additionalContext: string;
  };
}
