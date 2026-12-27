import type { HookCallback } from '@anthropic-ai/claude-agent-sdk/core';

/** Lets a run use the Dash tools without asking its owner. */
export interface DashToolApproval {
  /** The `PreToolUse` hook that answers a call of a Dash tool, and no other. */
  readonly preToolUse: HookCallback;
}
