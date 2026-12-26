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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const ada = { principalId: taskIds.ada, workspaceId: foundingWorkspaceId };
const grace = { principalId: taskIds.grace, workspaceId: foundingWorkspaceId };
const colleagues = { ownerUserId: taskIds.grace };
let started: PersonalBenchesWorld | undefined;

/** The world the suite opened, with a colleague's work in the states the toggle reads. */
class ColleagueWork {
  static world(): PersonalBenchesWorld {
    if (started === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return started;
  }

  static queued = async (): Promise<void> => {
    await TaskQueueing.queue(ColleagueWork.world().store, colleagues);
  };

  static held = async (
    state: 'running' | 'waiting_on_you' | 'resumable',
  ): Promise<void> => {
    const { store } = ColleagueWork.world();
    const task = await TaskQueueing.claimed(store, {
      ...colleagues,
      kind: 'chat',
      now: taskEpoch,
    });
    await store.tasks.applyUpdate({
      taskId: task.id,
      claimId: TaskQueueing.claimIdOf(task),
      state,
      now: TaskFixtures.after(1),
    });
  };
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
});

afterAll(async () => {
  await started?.stop();
});

describe.skipIf(databaseUrl === null)(
  'PUT /api/benches/:benchId/personal',
  () => {
    it('lets the pairer mark the bench Personal and Shared again, and lists both', async () => {
      const world = ColleagueWork.world();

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
      const world = ColleagueWork.world();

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
      const world = ColleagueWork.world();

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
      const world = ColleagueWork.world();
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
    it.each([
      ['queued', ColleagueWork.queued],
      ['resumable', () => ColleagueWork.held('resumable')],
    ])(
      'is refused while a colleague’s task is %s, and Shared never is',
      async (_state, arrange) => {
        const world = ColleagueWork.world();
        await arrange();

        const refused = await world.mark({ as: ada, personal: true });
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

    it.each([
      ['a colleague’s running task', () => ColleagueWork.held('running')],
      [
        'a colleague’s task waiting on them',
        () => ColleagueWork.held('waiting_on_you'),
      ],
      [
        'the pairer’s own queued task',
        async () => {
          await TaskQueueing.queue(ColleagueWork.world().store);
        },
      ],
      [
        'a colleague’s queued task on another bench',
        async () => {
          await TaskQueueing.queue(ColleagueWork.world().store, {
            ...colleagues,
            benchId: taskIds.spareBench,
          });
        },
      ],
    ])('is allowed over %s', async (_work, arrange) => {
      await arrange();

      await expect(
        ColleagueWork.world().mark({ as: ada, personal: true }),
      ).resolves.toMatchObject({ statusCode: 200, body: { personal: true } });
    });
  },
);
