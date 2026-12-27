import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { BenchSettings } from '#src/benches/contracts/bench-config.ts';
import { DrizzleBenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { DrizzlePersonalBenchRepository } from '#src/benches/repositories/personal-benches/personal-bench-repository.ts';
import {
  type OwnedBenchSettings,
  RepositoryOwnedBenchSettings,
} from '#src/benches/services/owned-bench-settings/owned-bench-settings.ts';
import { DatabaseLockWaits } from '#src/tasks/__tests__/support/benches/database-lock-waits.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import {
  taskEpoch,
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import type { StartedThreadTask } from '#src/tasks/repositories/task-insertion/task-insertion-repository.ts';
import {
  DrizzleMissionTaskRepository,
  type MissionTaskStart,
} from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const name = 'dash_test_personal_bench_locking';
const colleagues = {
  ownerUserId: taskIds.grace,
  benchId: taskIds.deskBench,
};

type Insert = () => Promise<Task | MissionTaskStart | StartedThreadTask>;

let store: TasksDatabase;
let blocker: DatabaseLockWaits;

/** The ways a task is stored, and the pairer's toggle, over the suite's database. */
class Contenders {
  /** Each makes everything an insert needs before it locks, and answers the insert. */
  static readonly INSERTS = [
    [
      'a task in a new thread',
      async (): Promise<Insert> => {
        const { workspaceId, ...thread } = TaskFixtures.thread(colleagues);
        const { threadId, ...task } = TaskFixtures.task('unused', colleagues);
        return () => store.tasks.insertInNewThread({ thread, task });
      },
    ],
    [
      'a task in an answered thread',
      async (): Promise<Insert> => {
        const { id } = await store.threads.insert({
          thread: TaskFixtures.thread(colleagues),
          now: taskEpoch,
        });
        await store.threads.setStatus({
          workspaceId: foundingWorkspaceId,
          threadId: id,
          status: 'answered',
          now: TaskFixtures.after(1),
        });
        const task = TaskFixtures.task(id, {
          ...colleagues,
          queuedAt: TaskFixtures.after(2),
        });
        return () => store.tasks.insert(task);
      },
    ],
    [
      'a mission',
      async (): Promise<Insert> => {
        const missions = new DrizzleMissionTaskRepository({
          database: store.database,
        });
        return () => missions.start(MissionFixtures.newMission(colleagues));
      },
    ],
  ] as const;

  static settings(): OwnedBenchSettings {
    const { database } = store;
    return new RepositoryOwnedBenchSettings({
      repository: new DrizzleBenchConfigRepository({ database }),
      principals: new DrizzleServicePrincipalRepository({ database }),
      personalBenches: new DrizzlePersonalBenchRepository({ database }),
    });
  }

  static markPersonal(): Promise<BenchSettings> {
    return Contenders.settings().setPersonal({
      workspaceId: foundingWorkspaceId,
      benchId: 'desk-bench',
      userId: taskIds.ada,
      personal: true,
    });
  }

  /** The stored threads, and the queued tasks. */
  static async stored(): Promise<[ResearchThread[], Task[]]> {
    return [
      await store.threads.list({ workspaceId: foundingWorkspaceId }),
      await store.tasks.queuedWithBench(),
    ];
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await TasksDatabase.open({ serverUrl: databaseUrl, name });
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    await store.reset();
    blocker = await DatabaseLockWaits.open({ serverUrl: databaseUrl, name });
  }
});

afterEach(async () => {
  if (databaseUrl !== null) {
    await blocker.close();
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await store.close();
  }
});

describe.skipIf(databaseUrl === null).each(Contenders.INSERTS)(
  'Storing %s while its bench turns Personal',
  (_what, prepare) => {
    it('makes the toggle wait for the insert, then refuses it', async () => {
      const insert = await prepare();
      await blocker.run('begin');
      await blocker.run('lock table task in share mode');
      const inserted = insert();
      const inserting = await blocker.waiterOn(blocker.pid);
      const marked = expect(Contenders.markPersonal()).rejects.toMatchObject({
        statusCode: 409,
        code: 'BENCH_HAS_OTHERS_WORK',
      });
      await blocker.waiterOn(inserting);

      await blocker.run('commit');

      await inserted;
      await marked;
    });

    it('makes the insert wait for the toggle, then refuses it and stores nothing', async () => {
      const insert = await prepare();
      const before = await Contenders.stored();
      await blocker.run('begin');
      await blocker.run('lock table task in access exclusive mode');
      const marked = Contenders.markPersonal();
      const marking = await blocker.waiterOn(blocker.pid);
      const inserted = expect(insert()).rejects.toMatchObject({
        statusCode: 409,
        code: 'TASK_BENCH_PERSONAL',
      });
      await blocker.waiterOn(marking);

      await blocker.run('commit');

      await expect(marked).resolves.toMatchObject({ personal: true });
      await inserted;
      await expect(Contenders.stored()).resolves.toEqual(before);
    });

    it('waits for a workspace being deleted without holding the bench', async () => {
      const insert = await prepare();
      await blocker.run('begin');
      await blocker.run(
        `select id from workspace where id = '${foundingWorkspaceId}' for update`,
      );
      const inserted = insert();
      await blocker.waiterOn(blocker.pid);

      await blocker.run(
        `select principal_id from service_profile where principal_id = '${taskIds.deskBench}' for update nowait`,
      );
      await blocker.run('rollback');

      await expect(inserted).resolves.toBeDefined();
    });
  },
);
