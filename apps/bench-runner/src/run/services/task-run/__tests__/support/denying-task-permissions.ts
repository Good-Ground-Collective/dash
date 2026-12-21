import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk/core';

import type { TaskPermissions } from '#src/run/services/task-permissions/task-permissions.ts';

/** `TaskPermissions` that denies every call and remembers the tools it was asked about. */
export class DenyingTaskPermissions implements TaskPermissions {
  readonly toolNames: string[] = [];

  decide(props: { toolName: string }): Promise<PermissionResult> {
    this.toolNames.push(props.toolName);
    return Promise.resolve({
      behavior: 'deny',
      message: 'Denied for the test',
    });
  }

  idle(): Promise<void> {
    return Promise.resolve();
  }
}
