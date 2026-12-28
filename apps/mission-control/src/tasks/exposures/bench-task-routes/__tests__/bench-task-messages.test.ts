import { describe, expect, it } from 'vitest';

import { BenchTaskEnvelopes } from '#src/tasks/__tests__/support/bench/bench-task-envelopes.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { BenchTaskMessages } from '#src/tasks/exposures/bench-task-routes/bench-task-messages.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('BenchTaskMessages.update', () => {
  it('passes the rate-limit reading of a task.update through', () => {
    const rateLimit = {
      status: 'allowed',
      rateLimitType: 'five_hour',
      utilization: 0.5,
      observedAt: '2026-03-01T12:00:00Z',
    } as const;

    const update = BenchTaskMessages.update({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      message: BenchTaskEnvelopes.update({
        taskId: '00000000-0000-4000-8000-000000000001',
        claimId: '00000000-0000-4000-8000-000000000002',
        state: 'running',
        rateLimit,
      }),
    });

    expect(update.rateLimit).toEqual(rateLimit);
  });
});
