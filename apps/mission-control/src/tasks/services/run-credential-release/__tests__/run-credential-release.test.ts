import { describe, expect, it, vi } from 'vitest';

import { CredentialsRevokedError } from '#src/agent-profiles/errors.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { FencedRunCredentialRelease } from '#src/tasks/services/run-credential-release/run-credential-release.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A release for a personal run claimed just now, whose bench no principal record names. */
class UnknownBenchRun {
  static async claimed() {
    const world = new InMemoryTaskWorld();
    await world.claudeTokens.holdOwnTokens();
    const task = await TaskQueueing.claimed(world, { now: new Date() });
    const release = new FencedRunCredentialRelease({
      tasks: world.tasks,
      issuer: { issue: vi.fn() },
      personalIssuer: {
        issue: async () => ({
          claude: { tokenId: 'token', token: 'sk-ant-oat01-test-DDDD' },
          github: null,
        }),
      },
      principals: { find: async () => null },
      jiraIssuer: { issue: async () => undefined },
    });
    const issue = () =>
      release.issue({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
      });
    return { world, issue };
  }
}

describe('FencedRunCredentialRelease', () => {
  it('restricts a run when no record says who paired the bench', async () => {
    const { issue } = await UnknownBenchRun.claimed();

    await expect(issue()).resolves.toMatchObject({ restricted: true });
  });

  it('refuses a task whose credentials were revoked', async () => {
    const { world, issue } = await UnknownBenchRun.claimed();

    await world.revokeRunsOf({ userId: taskIds.ada, now: new Date() });

    await expect(issue()).rejects.toThrow(CredentialsRevokedError);
  });
});
