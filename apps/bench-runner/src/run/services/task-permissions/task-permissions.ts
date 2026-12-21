import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk/core';

import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';

export interface TaskPermissions {
  /** Decides one tool call that reached the permission check. It always resolves with a decision. */
  decide(props: {
    start: StartLine;
    sessionId: string | undefined;
    toolName: string;
    input: unknown;
    toolUseId: string;
    signal: AbortSignal;
  }): Promise<PermissionResult>;

  /** Resolves once every decision still open has been answered, so a stopped task has withdrawn its prompts. */
  idle(): Promise<void>;
}
