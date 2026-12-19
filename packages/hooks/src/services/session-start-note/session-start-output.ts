/** What the hook prints so Claude Code adds a note to the session's context. */
export interface SessionStartOutput {
  hookSpecificOutput: {
    hookEventName: 'SessionStart';
    additionalContext: string;
  };
}
