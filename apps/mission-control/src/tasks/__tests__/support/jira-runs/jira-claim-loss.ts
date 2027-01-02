import { vi } from 'vitest';

import type { BenchTasksHarness } from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What takes a claim away from a bench while its run's credentials are gathered. */
export class JiraClaimLoss {
  /** A lapse moves the clock past the lease, so the test must fake `Date`. */
  static async of(props: {
    harness: BenchTasksHarness;
    taskId: string;
    happened: 'lapsed' | 'revoked';
  }): Promise<void> {
    if (props.happened === 'lapsed') {
      vi.setSystemTime(Date.now() + 2 * taskLimits.leaseTtlMs);
      return;
    }
    await props.harness.world.tasks.requestCancel({
      workspaceId: foundingWorkspaceId,
      taskId: props.taskId,
      now: new Date(),
      revoked: true,
    });
  }
}
