import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk/core';

import type { PermissionRequest } from '#src/run/services/task-permissions/permission-request.ts';

export interface TaskPermissions {
  /** Decides one tool call that reached the permission check. It always resolves with a decision. */
  decide(props: PermissionRequest): Promise<PermissionResult>;

  /** Resolves once every decision still open has been answered, so a stopped task has withdrawn its prompts. */
  idle(): Promise<void>;
}
