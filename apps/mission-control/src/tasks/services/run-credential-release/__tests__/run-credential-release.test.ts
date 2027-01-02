import { afterEach, describe, expect, it, vi } from 'vitest';

import { CredentialsRevokedError } from '#src/agent-profiles/errors.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { InMemoryJiraRuns } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-runs.ts';
import { JiraRunTasks } from '#src/tasks/__tests__/support/jira-runs/jira-run-tasks.ts';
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

/**
 * A Jira mission with no agent, asking for its credentials on a faked clock, whose own logins
 * answer only once `answerOthers` is called and whose Jira login never does.
 */
class SlowJiraMissionRun {
  static async asked() {
    const world = new InMemoryTaskWorld();
    await world.claudeTokens.holdOwnTokens();
    const place = {
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
    };
    const { id: taskId } = await TaskQueueing.queue(world, {
      ...JiraRunTasks.mission(),
      benchId: place.benchId,
      ownerUserId: taskIds.ada,
    });
    const claimed = await world.tasks.claim({
      ...place,
      taskId,
      now: new Date(),
    });
    if (claimed.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${claimed.kind}`);
    }
    const claimId = TaskQueueing.claimIdOf(claimed.task);

    const jira = new InMemoryJiraRuns({ world });
    jira.answer = () => Promise.withResolvers<never>().promise;
    const othersAsked = Promise.withResolvers<void>();
    const others = Promise.withResolvers<void>();
    const release = new FencedRunCredentialRelease({
      tasks: world.tasks,
      issuer: { issue: vi.fn() },
      personalIssuer: {
        issue: async () => {
          othersAsked.resolve();
          await others.promise;
          return {
            claude: { tokenId: 'token', token: 'sk-ant-oat01-test-DDDD' },
            github: null,
          };
        },
      },
      principals: { find: async () => null },
      jiraIssuer: jira.issuer,
    });

    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const askedAt = Date.now();
    const answer = release.issue({ ...place, taskId, claimId });
    await othersAsked.promise;
    return {
      jira,
      answer,
      askedAt,
      answerOthers: () => others.resolve(),
      stored: async () =>
        (await world.tasks.held(place)).find(({ id }) => id === taskId),
    };
  }
}

const noJiraLogin = {
  claude: { tokenId: 'token' },
  jira: { reason: 'unavailable' },
};

describe('FencedRunCredentialRelease', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers the other logins within the bench’s 20 seconds when they are slow and Jira hangs', async () => {
    const run = await SlowJiraMissionRun.asked();

    await vi.advanceTimersByTimeAsync(13_000);
    run.answerOthers();
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(run.answer).resolves.toMatchObject(noJiraLogin);
    expect(Date.now() - run.askedAt).toBeLessThan(20_000);
    expect(run.jira.asked).toHaveLength(1);
    await expect(run.stored()).resolves.toMatchObject({ jiraAccess: null });
  });

  it('asks Jira for nothing when the other logins took all its time', async () => {
    const run = await SlowJiraMissionRun.asked();

    await vi.advanceTimersByTimeAsync(16_000);
    run.answerOthers();

    await expect(run.answer).resolves.toMatchObject(noJiraLogin);
    expect(run.jira.asked).toEqual([]);
  });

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
