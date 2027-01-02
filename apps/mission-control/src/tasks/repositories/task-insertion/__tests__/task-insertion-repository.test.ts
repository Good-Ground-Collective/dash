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

import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskFixtures } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import type { StartedThreadTask } from '#src/tasks/repositories/task-insertion/task-insertion-repository.ts';

/** The refusal of the one-open-preparation-chat index, which no stored chat accounts for here. */
const unexplainedRefusal = {
  cause: { code: '23505', constraint: 'task_open_preparation_idx' },
};

const { objectiveId } = MissionFixtures.ASKED;

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)(
  'DrizzleTaskInsertionRepository when a preparation chat is refused and none is open',
  () => {
    let store: TasksDatabase;

    beforeAll(async () => {
      store = await TasksDatabase.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_task_insertion',
      });
    });
    beforeEach(async () => {
      await store.reset();
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });
    afterAll(async () => {
      await store.close();
    });

    /** Has the first `refusals` inserts of the next transaction refused, and returns the count of inserts tried. */
    function refuseInserts(refusals: number): () => number {
      const { database } = store;
      const inWorkspace = database.inWorkspace.bind(database);
      let tried = () => 0;
      vi.spyOn(database, 'inWorkspace').mockImplementationOnce(
        (workspaceId, work) =>
          inWorkspace(workspaceId, (transaction) => {
            const insert = vi.spyOn(transaction, 'transaction');
            for (let refusal = 0; refusal < refusals; refusal += 1) {
              insert.mockRejectedValueOnce(unexplainedRefusal);
            }
            tried = () => insert.mock.calls.length;
            return work(transaction);
          }),
      );
      return () => tried();
    }

    function start(): Promise<StartedThreadTask> {
      const { threadId: _, ...task } = TaskFixtures.task('', {
        kind: 'chat',
        preparationObjectiveId: objectiveId,
      });
      return store.tasks.insertInNewThread({
        thread: TaskFixtures.thread(),
        task,
      });
    }

    it('gives up after three attempts and throws the refusal', async () => {
      const tried = refuseInserts(4);

      await expect(start()).rejects.toBe(unexplainedRefusal);
      expect(tried()).toBe(3);
    });

    it('stores the chat when the last attempt succeeds', async () => {
      const tried = refuseInserts(2);

      await expect(start()).resolves.toMatchObject({
        task: { preparationObjectiveId: objectiveId },
      });
      expect(tried()).toBe(3);
    });
  },
);
