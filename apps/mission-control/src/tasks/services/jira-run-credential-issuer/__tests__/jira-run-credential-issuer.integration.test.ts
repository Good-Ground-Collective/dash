import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { InMemoryJiraPeople } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-people.ts';
import {
  InMemoryJiraRuns,
  jiraRunToken,
} from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-runs.ts';
import { JiraRunTasks } from '#src/tasks/__tests__/support/jira-runs/jira-run-tasks.ts';
import { HeldTaskObjectives } from '#src/tasks/__tests__/support/missions/held-task-objectives.ts';
import { InMemoryMissionObjectives } from '#src/tasks/__tests__/support/missions/in-memory-mission-objectives.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import {
  DrizzleRunJiraAccessRepository,
  type RunJiraAccessRepository,
} from '#src/tasks/repositories/run-jira-access/run-jira-access-repository.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { FencedJiraRunCredentialIssuer } from '#src/tasks/services/jira-run-credential-issuer/jira-run-credential-issuer.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

let store: TasksDatabase;

/** A claimed mission on a Jira epic in Postgres, and the issuer that keeps its access there. */
class StoredRun {
  /** `asking` runs once the mission is claimed, right before its login is asked for. */
  static async issue(
    props: { runAccess?: RunJiraAccessRepository; asking?: () => void } = {},
  ) {
    const place = {
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
    };
    const { id } = await TaskQueueing.queue(store, JiraRunTasks.mission());
    await store.tasks.claim({ ...place, taskId: id, now: new Date() });
    const [task] = await store.tasks.held(place);
    if (task === undefined) {
      throw new TypeError('The bench did not claim the mission');
    }
    const objectives = new InMemoryMissionObjectives({
      visibleTo: () => foundingWorkspaceId,
    });
    HeldTaskObjectives.into(objectives);
    const issuer = new FencedJiraRunCredentialIssuer({
      access: () => ({ login: async () => InMemoryJiraRuns.login('app') }),
      objectives,
      requesters: new InMemoryJiraPeople(),
      runAccess:
        props.runAccess ??
        new DrizzleRunJiraAccessRepository({ database: store.database }),
    });
    props.asking?.();
    return issuer.issue({
      ...place,
      task,
      claimId: TaskQueueing.claimIdOf(task),
      requestedAt: new Date(),
    });
  }

  static async rows(): Promise<string> {
    const { system } = store.database;
    return JSON.stringify([
      await system.select().from(taskTable),
      await system.select().from(researchThreadTable),
    ]);
  }
}

/** Writes the access to Postgres only once `released` settles. */
class HeldBackWrite implements RunJiraAccessRepository {
  readonly started = Promise.withResolvers<void>();
  readonly released = Promise.withResolvers<void>();

  async record(props: Parameters<RunJiraAccessRepository['record']>[0]) {
    this.started.resolve();
    await this.released.promise;
    await new DrizzleRunJiraAccessRepository({
      database: store.database,
    }).record(props);
  }
}

describe.skipIf(databaseUrl === null)('a Jira login in Postgres', () => {
  beforeAll(async () => {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_jira_run_logins',
    });
  }, 60_000);

  beforeEach(async () => {
    await store.reset();
    await store.claudeTokens.holdOwnTokens();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await store.close();
  });

  it('is answered with its access kept, and its token in no row', async () => {
    await expect(StoredRun.issue()).resolves.toMatchObject({
      token: jiraRunToken,
    });

    const rows = await StoredRun.rows();
    expect(rows).toContain('"jiraAccess":{');
    expect(rows).not.toContain(jiraRunToken);
  });

  it('is answered when keeping its access outlasts the time to gather it', async () => {
    const write = new HeldBackWrite();
    const issuing = StoredRun.issue({
      runAccess: write,
      asking: () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      },
    });
    await write.started.promise;
    await vi.advanceTimersByTimeAsync(15_000);
    vi.useRealTimers();
    write.released.resolve();

    await expect(issuing).resolves.toMatchObject({ token: jiraRunToken });
    expect(await StoredRun.rows()).toContain('"jiraAccess":{');
  });

  it('is withheld, and logged without it, when the database refuses the write', async () => {
    const logger = DBOS.logger;
    vi.spyOn(DBOS, 'logger', 'get').mockReturnValue(logger);
    const warn = vi.spyOn(logger, 'warn').mockReturnValue();
    vi.spyOn(
      DrizzleRunJiraAccessRepository.prototype,
      'record',
    ).mockRejectedValue(new Error(`write refused near ${jiraRunToken}`));

    await expect(StoredRun.issue()).resolves.toEqual({
      reason: 'unavailable',
    });

    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain(jiraRunToken);
    expect(await StoredRun.rows()).not.toContain(jiraRunToken);
  });
});
