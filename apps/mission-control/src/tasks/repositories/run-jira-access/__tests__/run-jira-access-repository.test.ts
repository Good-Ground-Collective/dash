import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { CredentialsRevokedError } from '#src/agent-profiles/errors.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { TaskLeaseLostError } from '#src/tasks/errors.ts';
import { DrizzleRunJiraAccessRepository } from '#src/tasks/repositories/run-jira-access/run-jira-access-repository.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
const access = { site: 'acme.atlassian.net', kind: 'app' } as const;

let store: TasksDatabase;

beforeAll(async () => {
  if (databaseUrl === null) return;
  store = await TasksDatabase.open({
    serverUrl: databaseUrl,
    name: 'dash_test_run_jira_access',
  });
}, 60_000);

beforeEach(async () => {
  if (databaseUrl === null) return;
  await store.reset();
  await store.claudeTokens.holdOwnTokens();
});

afterAll(async () => {
  if (databaseUrl === null) return;
  await store.close();
});

/** A mission chat the desk bench claimed, and the record of its Jira access. */
class ClaimedRun {
  static async start() {
    const task = await TaskQueueing.claimed(store, {
      now: new Date(),
      kind: 'chat',
    });
    const claimId = TaskQueueing.claimIdOf(task);
    const place = { workspaceId: foundingWorkspaceId, taskId: task.id };
    const record = (
      changes: Partial<
        Parameters<DrizzleRunJiraAccessRepository['record']>[0]
      > = {},
    ) =>
      new DrizzleRunJiraAccessRepository({ database: store.database }).record({
        ...place,
        benchId: taskIds.deskBench,
        claimId,
        access,
        now: new Date(),
        ...changes,
      });
    const stored = async () => (await store.tasks.find(place))?.jiraAccess;
    return { task, claimId, place, record, stored };
  }
}

describe.skipIf(databaseUrl === null)('the Jira access a run used', () => {
  it('keeps the latest access on the task', async () => {
    const run = await ClaimedRun.start();

    await run.record();
    await run.record({ access: { ...access, kind: 'service-account' } });

    await expect(run.stored()).resolves.toEqual({
      ...access,
      kind: 'service-account',
    });
  });

  it.each([
    ['another claim', { claimId: crypto.randomUUID() }],
    ['another bench', { benchId: taskIds.spareBench }],
    ['another workspace', { workspaceId: otherWorkspaceId }],
    [
      'a time past the lease',
      { now: new Date(Date.now() + 2 * taskLimits.leaseTtlMs) },
    ],
  ])('keeps nothing for %s', async (_, changes) => {
    const run = await ClaimedRun.start();

    await expect(run.record(changes)).rejects.toThrow(TaskLeaseLostError);
    await expect(run.stored()).resolves.toBeNull();
  });

  it('keeps nothing once the credentials were revoked', async () => {
    const run = await ClaimedRun.start();
    await store.tasks.requestCancel({
      ...run.place,
      now: new Date(),
      revoked: true,
    });

    await expect(run.record()).rejects.toThrow(CredentialsRevokedError);
    await expect(run.stored()).resolves.toBeNull();
  });

  it('stays when the task ends', async () => {
    const run = await ClaimedRun.start();
    await run.record();

    await store.tasks.finish({
      ...run.place,
      benchId: taskIds.deskBench,
      claimId: run.claimId,
      outcome: 'done',
      now: new Date(),
    });

    await expect(run.stored()).resolves.toEqual(access);
  });

  it('is cleared when a resumable chat is queued again', async () => {
    const run = await ClaimedRun.start();
    await run.record();
    await store.tasks.applyUpdate({
      ...run.place,
      claimId: run.claimId,
      state: 'resumable',
      now: new Date(),
    });

    await store.chatTasks.resume(run.place);

    await expect(run.stored()).resolves.toBeNull();
  });
});
