import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { PersonalBenchesWorld } from '#src/benches/__tests__/support/personal-benches-world.ts';
import {
  taskEpoch,
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { NewTask } from '#src/tasks/contracts/task.ts';
import {
  openTaskStates,
  type TaskOutcome,
  taskOutcomes,
} from '#src/tasks/definitions/task-states/task-states.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const ada = { principalId: taskIds.ada, workspaceId: foundingWorkspaceId };
const grace = { principalId: taskIds.grace, workspaceId: foundingWorkspaceId };
const colleagues = { ownerUserId: taskIds.grace };
const pairers = { ownerUserId: taskIds.ada };
let started: PersonalBenchesWorld | undefined;

type OpenState = (typeof openTaskStates)[number];
type Placement = Pick<NewTask, 'ownerUserId'> & { benchId?: string };

/** The world the suite opened, with work on its benches in each state a task can be in. */
class BenchWork {
  /** How to leave a task in each open state. A new open state has no entry, so its cases fail until it gets one. */
  static readonly OPEN = {
    queued: async (placement: Placement) => {
      await TaskQueueing.queue(BenchWork.world().store, placement);
    },
    running: (placement: Placement) => BenchWork.held('running', placement),
    waiting_on_you: (placement: Placement) =>
      BenchWork.held('waiting_on_you', placement),
    resumable: (placement: Placement) => BenchWork.held('resumable', placement),
  } satisfies Record<OpenState, (placement: Placement) => Promise<void>>;

  static world(): PersonalBenchesWorld {
    if (started === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return started;
  }

  static async finished(outcome: TaskOutcome): Promise<void> {
    const { store } = BenchWork.world();
    const task = await TaskQueueing.claimed(store, {
      ...colleagues,
      now: taskEpoch,
    });
    await store.tasks.finish({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      claimId: TaskQueueing.claimIdOf(task),
      benchId: taskIds.deskBench,
      outcome,
      now: TaskFixtures.after(1),
    });
  }

  private static async held(
    state: Exclude<OpenState, 'queued'>,
    placement: Placement,
  ): Promise<void> {
    const { store } = BenchWork.world();
    const task = await TaskQueueing.claimed(store, {
      ...placement,
      kind: 'chat',
      now: taskEpoch,
    });
    await store.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      claimId: TaskQueueing.claimIdOf(task),
      state,
      now: TaskFixtures.after(1),
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    started = await PersonalBenchesWorld.start({
      serverUrl: databaseUrl,
      name: 'dash_test_personal_benches',
    });
  }
});

beforeEach(async () => {
  await started?.store.reset();
  await started?.store.claudeTokens.holdOwnTokens();
});

afterAll(async () => {
  await started?.stop();
});

describe.skipIf(databaseUrl === null)(
  'PUT /api/benches/:benchId/personal',
  () => {
    it('lets the pairer mark the bench Personal and Shared again, and lists both', async () => {
      const world = BenchWork.world();

      const marked = await world.mark({ as: ada, personal: true });
      const listed = await world.list(grace);
      const shared = await world.mark({ as: ada, personal: false });

      expect(marked).toMatchObject({
        statusCode: 200,
        body: {
          benchId: 'desk-bench',
          pairerUserId: taskIds.ada,
          personal: true,
        },
      });
      expect(listed).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            benchId: 'desk-bench',
            pairerUserId: taskIds.ada,
            personal: true,
          }),
          expect.objectContaining({
            benchId: 'grace-bench',
            pairerUserId: taskIds.grace,
            personal: false,
          }),
        ]),
      );
      expect(shared).toMatchObject({
        statusCode: 200,
        body: { personal: false },
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PUT /api/benches/:benchId/personal refusals',
  () => {
    it('refuses anyone signed out, and a person with no active workspace', async () => {
      const world = BenchWork.world();

      const signedOut = await world.mark({ as: null, personal: true });
      const nowhere = await world.mark({
        as: { ...ada, workspaceId: null },
        personal: true,
      });

      expect(signedOut.statusCode).toBe(401);
      expect(nowhere).toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
    });

    it('refuses a colleague, whichever way they ask', async () => {
      const world = BenchWork.world();

      for (const personal of [true, false]) {
        await expect(
          world.mark({ as: grace, personal }),
        ).resolves.toMatchObject({
          statusCode: 403,
          body: { code: 'BENCH_PAIRER_ONLY' },
        });
      }
    });

    it('answers 404 for another workspace’s bench and an unknown one', async () => {
      const world = BenchWork.world();
      const elsewhere = await world.graceJoinsAnotherWorkspace();

      const theirs = await world.mark({ as: elsewhere, personal: true });
      const unknown = await world.mark({
        as: ada,
        personal: true,
        benchId: 'nowhere',
      });

      for (const answer of [theirs, unknown]) {
        expect(answer).toMatchObject({
          statusCode: 404,
          body: { code: 'BENCH_NOT_FOUND' },
        });
      }
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Marking a bench with work on it Personal',
  () => {
    it.each(openTaskStates)(
      'is refused while a colleague’s task is %s, and Shared never is',
      async (state) => {
        const world = BenchWork.world();
        await BenchWork.OPEN[state](colleagues);

        const refused = await world.mark({ as: ada, personal: true });
        await world.store.markPersonal(taskIds.deskBench);
        const shared = await world.mark({ as: ada, personal: false });

        expect(refused).toMatchObject({
          statusCode: 409,
          body: { code: 'BENCH_HAS_OTHERS_WORK' },
        });
        expect(shared).toMatchObject({
          statusCode: 200,
          body: { personal: false },
        });
      },
    );
  },
);

describe.skipIf(databaseUrl === null)(
  'Marking a bench Personal with work that does not block it',
  () => {
    const marked = { statusCode: 200, body: { personal: true } };

    it.each(openTaskStates)(
      'is allowed while the pairer’s own task is %s',
      async (state) => {
        await BenchWork.OPEN[state](pairers);

        await expect(
          BenchWork.world().mark({ as: ada, personal: true }),
        ).resolves.toMatchObject(marked);
      },
    );

    it.each(openTaskStates)(
      'is allowed while a colleague’s task on another bench is %s',
      async (state) => {
        await BenchWork.OPEN[state]({
          ...colleagues,
          benchId: taskIds.spareBench,
        });

        await expect(
          BenchWork.world().mark({ as: ada, personal: true }),
        ).resolves.toMatchObject(marked);
      },
    );

    it.each(taskOutcomes)(
      'is allowed once a colleague’s task is %s',
      async (outcome) => {
        await BenchWork.finished(outcome);

        await expect(
          BenchWork.world().mark({ as: ada, personal: true }),
        ).resolves.toMatchObject(marked);
      },
    );

    it.each(openTaskStates)(
      'saves a Personal bench marked Personal again while a colleague’s task is %s',
      async (state) => {
        const world = BenchWork.world();
        await BenchWork.OPEN[state](colleagues);
        await world.store.markPersonal(taskIds.deskBench);

        await expect(
          world.mark({ as: ada, personal: true }),
        ).resolves.toMatchObject(marked);
      },
    );
  },
);
