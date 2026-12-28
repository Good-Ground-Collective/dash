import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';
import { eq, sql } from 'drizzle-orm';

import {
  taskEpoch,
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import type { MissionSettings } from '#src/tasks/contracts/task-mission.ts';
import type { TaskClaimResult } from '#src/tasks/contracts/task-operations.ts';
import { TaskBenchPersonalError } from '#src/tasks/errors.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const colleagues = { ownerUserId: taskIds.grace };

let store: TasksDatabase;

/** What the desk bench is offered and claims while its daemon can run every kind of task. */
class PersonalBenchOffers {
  private static readonly EVERY_KIND = {
    chat: true,
    agents: true,
    personal: true,
  };

  static async ids(): Promise<string[]> {
    const offers = await store.tasks.offers(
      { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
      10,
      PersonalBenchOffers.EVERY_KIND,
    );
    return offers.map((task) => task.id);
  }

  static claim(taskId: string): Promise<TaskClaimResult> {
    return store.tasks.claim({
      workspaceId: foundingWorkspaceId,
      ...PersonalBenchOffers.EVERY_KIND,
      benchId: taskIds.deskBench,
      taskId,
      now: taskEpoch,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await TasksDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_personal_bench_exclusions',
    });
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    await store.reset();
    await store.claudeTokens.holdOwnTokens();
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await store.close();
  }
});

describe.skipIf(databaseUrl === null)('A Personal bench', () => {
  it('is offered and claims only its pairer’s queued work', async () => {
    const own = await TaskQueueing.queue(store);
    const theirs = await TaskQueueing.queue(store, colleagues);
    const whileShared = await PersonalBenchOffers.ids();
    await store.markPersonal(taskIds.deskBench);

    const whilePersonal = await PersonalBenchOffers.ids();
    const refused = await PersonalBenchOffers.claim(theirs.id);
    const claimed = await PersonalBenchOffers.claim(own.id);

    expect(new Set(whileShared)).toEqual(new Set([own.id, theirs.id]));
    expect(whilePersonal).toEqual([own.id]);
    expect(refused).toEqual({ kind: 'unavailable' });
    expect(claimed).toMatchObject({ kind: 'claimed', task: { id: own.id } });
  });

  it('claims a colleague’s same task once it is Shared', async () => {
    const theirs = await TaskQueueing.queue(store, colleagues);

    await expect(PersonalBenchOffers.claim(theirs.id)).resolves.toMatchObject({
      kind: 'claimed',
      task: { id: theirs.id },
    });
  });

  it('leaves out a colleague’s agent task and takes its pairer’s', async () => {
    const agentId = await store.claudeTokens.addAgent();
    for (const ownerUserId of [taskIds.ada, taskIds.grace]) {
      await store.claudeTokens.lend({ agentId, ownerUserId });
    }
    const own = await TaskQueueing.queue(store, { agentId });
    const theirs = await TaskQueueing.queue(store, { ...colleagues, agentId });
    const whileShared = await PersonalBenchOffers.ids();
    await store.markPersonal(taskIds.deskBench);

    const whilePersonal = await PersonalBenchOffers.ids();
    const refused = await PersonalBenchOffers.claim(theirs.id);
    const claimed = await PersonalBenchOffers.claim(own.id);

    expect(new Set(whileShared)).toEqual(new Set([own.id, theirs.id]));
    expect(whilePersonal).toEqual([own.id]);
    expect(refused).toEqual({ kind: 'unavailable' });
    expect(claimed).toMatchObject({ kind: 'claimed', task: { id: own.id } });
  });
});

describe.skipIf(databaseUrl === null)('Work on a Personal bench', () => {
  it('still needs a daemon that runs tasks with no agent', async () => {
    const own = await TaskQueueing.queue(store);
    await store.markPersonal(taskIds.deskBench);

    const offers = await store.tasks.offers(
      { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
      10,
      {
        personal: false,
      },
    );
    const claim = await store.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: own.id,
      now: taskEpoch,
      personal: false,
    });

    expect(offers).toEqual([]);
    expect(claim).toEqual({ kind: 'unavailable' });
  });

  it('keeps a colleague’s held task renewing, updating and finishing', async () => {
    const held = await TaskQueueing.claimed(store, {
      ...colleagues,
      now: taskEpoch,
    });
    const claim = {
      taskId: held.id,
      claimId: TaskQueueing.claimIdOf(held),
    };
    await store.markPersonal(taskIds.deskBench);

    const renewed = await store.tasks.renew({
      workspaceId: foundingWorkspaceId,
      ...claim,
      now: TaskFixtures.after(10),
    });
    const updated = await store.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      ...claim,
      state: 'running',
      now: TaskFixtures.after(20),
    });
    const finished = await store.tasks.finish({
      workspaceId: foundingWorkspaceId,
      ...claim,
      benchId: taskIds.deskBench,
      outcome: 'done',
      answer: 'An answer.',
      now: TaskFixtures.after(30),
    });

    expect([renewed.kind, updated.kind]).toEqual(['held', 'held']);
    expect(finished).toMatchObject({ task: { state: 'done' } });
  });
});

describe.skipIf(databaseUrl === null)('Queueing to a Personal bench', () => {
  it('stores no task of a colleague’s, and stores its pairer’s', async () => {
    await store.markPersonal(taskIds.deskBench);

    await expect(TaskQueueing.queue(store, colleagues)).rejects.toThrow(
      TaskBenchPersonalError,
    );

    await expect(TaskQueueing.queue(store)).resolves.toMatchObject({
      benchId: taskIds.deskBench,
    });
    await expect(store.tasks.queuedWithBench()).resolves.toHaveLength(1);
  });
});

/** Mission settings as a row may hold them, whatever its `sandbox`. */
type HandEditedSettings = Omit<MissionSettings, 'sandbox'> & {
  sandbox?: string | number | null;
};

/** Queues a mission and overwrites its stored settings with `settings`, as only a hand edit could. */
class StoredSettings {
  static async queued(settings: HandEditedSettings): Promise<string> {
    const task = await TaskQueueing.queue(store, {
      kind: 'chat',
      mission: MissionFixtures.ASKED,
    });
    await store.database.system
      .update(taskTable)
      .set({ missionSettings: sql`${JSON.stringify(settings)}::jsonb` })
      .where(eq(taskTable.id, task.id));
    return task.id;
  }

  static async offeredTo(os: string): Promise<string[]> {
    const offers = await store.tasks.offers(
      { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
      10,
      { os },
    );
    return offers.map((task) => task.id);
  }
}

const { sandbox: _sandbox, ...settingsBeforeSandbox } =
  MissionFixtures.ASKED.settings;

describe.skipIf(databaseUrl === null)('A stored mission sandbox', () => {
  it('reads a row without one as container, for any bench', async () => {
    const taskId = await StoredSettings.queued(settingsBeforeSandbox);

    await expect(StoredSettings.offeredTo('linux')).resolves.toEqual([taskId]);
    await expect(
      store.tasks.find({ workspaceId: foundingWorkspaceId, taskId }),
    ).resolves.toMatchObject({
      mission: { settings: { sandbox: 'container' } },
    });
  });

  it.each(['HOST', 'vm', '', null, 1])(
    'gives a row storing %j to no bench, and never reads it as host',
    async (sandbox) => {
      const taskId = await StoredSettings.queued({
        ...settingsBeforeSandbox,
        sandbox,
      });

      for (const os of ['darwin', 'linux']) {
        await expect(StoredSettings.offeredTo(os)).resolves.toEqual([]);
        await expect(
          store.tasks.claim({
            workspaceId: foundingWorkspaceId,
            benchId: taskIds.deskBench,
            taskId,
            now: taskEpoch,
            os,
          }),
        ).resolves.toEqual({ kind: 'unavailable' });
      }
      await expect(
        store.tasks.find({ workspaceId: foundingWorkspaceId, taskId }),
      ).resolves.toMatchObject({
        mission: { settings: { sandbox: 'container' } },
      });
    },
  );
});
