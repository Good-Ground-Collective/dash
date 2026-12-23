import { beforeEach, describe, expect, it } from 'vitest';

import { BenchTaskEnvelopes } from '#src/tasks/__tests__/support/bench/bench-task-envelopes.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { BenchTaskMessages } from '#src/tasks/exposures/bench-task-routes/bench-task-messages.ts';

const { ada, deskBench: benchId } = taskIds;

/** A claimed agent run of Ada's and the token it draws on. */
class AgentRun {
  static async claimed() {
    const services = new TaskServicesWorld();
    services.capableBenches.allowAgents(benchId);
    const agentId = services.agents.add({
      ownerUserId: ada,
      benchIds: [benchId],
      defaultBenchId: benchId,
    });
    const claudeTokenId = await services.world.claudeTokens.lend({ agentId });
    const { task } = await services.queue.create({
      ownerUserId: ada,
      question: 'What broke?',
      agentId,
    });
    const taskId = task.id;
    const { payload } = await services.benchQueue.claim({ benchId, taskId });
    return {
      services,
      claudeTokenId,
      ids: { taskId, claimId: payload.claimId },
    };
  }

  static async failed(
    run: Awaited<ReturnType<typeof AgentRun.claimed>>,
    code: string,
  ): Promise<void> {
    await run.services.benchQueue.finish(
      BenchTaskMessages.finish({
        benchId,
        message: BenchTaskEnvelopes.result({
          ...run.ids,
          outcome: 'failed',
          failure: { code, message: 'Claude refused the token of this run' },
          startedAt: '2026-03-01T12:00:00Z',
          endedAt: '2026-03-01T12:01:00Z',
        }),
      }),
    );
  }
}

describe('what a bench reports about the Claude token of an agent run', () => {
  let run: Awaited<ReturnType<typeof AgentRun.claimed>>;
  beforeEach(async () => {
    run = await AgentRun.claimed();
  });

  const token = () =>
    run.services.world.claudeTokens.tokens.find({ id: run.claudeTokenId });

  const announced = () => run.services.world.claudeTokens.announced;

  it('stores a rate-limit reading from a task.update on the token', async () => {
    await run.services.benchQueue.update(
      BenchTaskMessages.update({
        benchId,
        message: BenchTaskEnvelopes.update({
          ...run.ids,
          state: 'running',
          rateLimit: {
            status: 'rejected',
            rateLimitType: 'five_hour',
            utilization: 1.2,
            resetsAt: '2026-03-01T15:00:00Z',
            observedAt: '2026-03-01T12:00:00Z',
          },
        }),
      }),
    );

    await expect(token()).resolves.toMatchObject({
      rateLimitStatus: 'rejected',
      fiveHourUtilization: 1,
      fiveHourResetsAt: new Date('2026-03-01T15:00:00Z'),
      observedAt: new Date('2026-03-01T12:00:00Z'),
    });
    expect(announced()).toEqual([
      { userId: ada, claudeTokenId: run.claudeTokenId },
    ]);
  });

  it('marks the token broken when the run fails with claude_auth_failed', async () => {
    await AgentRun.failed(run, 'claude_auth_failed');

    await expect(token()).resolves.toMatchObject({
      brokenAt: expect.any(Date),
      brokenReason: 'Claude refused the token of this run',
    });
    expect(announced()).toEqual([
      { userId: ada, claudeTokenId: run.claudeTokenId },
    ]);
  });

  it('leaves the token alone when the run fails for another reason', async () => {
    await AgentRun.failed(run, 'runner_error');

    await expect(token()).resolves.toMatchObject({ brokenAt: null });
    expect(announced()).toEqual([]);
  });
});
