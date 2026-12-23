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

import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { TasksModule } from '#src/tasks/module.ts';

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)('TasksModule.on', () => {
  let store: TasksDatabase | undefined;

  beforeAll(async () => {
    if (databaseUrl !== null) {
      store = await TasksDatabase.open({
        serverUrl: databaseUrl,
        name: 'tasks_module_wiring',
      });
    }
  });
  beforeEach(async () => {
    await store?.reset();
  });
  afterAll(async () => {
    await store?.close();
  });

  it('closes the questions of the session of a task that ended, as the bench', async () => {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    const sessionQuestions = new RecordedSessionQuestions();
    const module = TasksModule.on({
      database: store.database,
      auth: new ServiceAccountHarness().auth,
      liveEvents: new InProcessLiveEvents(),
      sessionQuestions,
      store: null,
      agents: { forOwner: async () => null, namesFor: async () => new Map() },
      tokenSelection: store.claudeTokens.selection,
      tokenReadings: store.claudeTokens.readings,
    });
    const claimed = await TaskQueueing.claimed(store, { now: new Date() });
    const ended = { ...claimed, sessionId: 'session-1' };

    await module.changes.ended(ended);

    expect(sessionQuestions.cancelCalls).toEqual([
      {
        principalId: taskIds.deskBench,
        sessionId: 'session-1',
        transaction: null,
      },
    ]);
    expect(sessionQuestions.announced).toEqual([
      { ownerUserId: taskIds.ada, cancelled: [] },
    ]);
  });
});

describe('the live events of the task routes', () => {
  let harness: TasksHarness;
  let deskId: string;
  beforeEach(async () => {
    harness = await TasksHarness.start();
    deskId = await harness.pairBench({ benchId: 'desk' });
  });
  afterEach(async () => {
    await harness.stop();
  });

  it('tells Ada, and not Grace, of a new task and of her thread being answered', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    const ada = { kind: 'person', userId: harness.ownerId() };

    expect(harness.eventsOf('task.updated')).toEqual([
      {
        type: 'task.updated',
        audience: ada,
        data: { taskId, threadId, state: 'queued' },
      },
    ]);
    expect(harness.eventsOf('task.thread-updated')).toEqual([
      {
        type: 'task.thread-updated',
        audience: ada,
        data: { threadId, status: 'open', objectiveId: null },
      },
    ]);

    await harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${threadId}/answered`,
    });

    expect(harness.eventsOf('task.thread-updated')).toContainEqual({
      type: 'task.thread-updated',
      audience: ada,
      data: { threadId, status: 'answered', objectiveId: null },
    });
    expect(
      harness.published.filter(
        (event) =>
          event.audience.kind === 'person' &&
          event.audience.userId === harness.otherId(),
      ),
    ).toEqual([]);
  });
});
