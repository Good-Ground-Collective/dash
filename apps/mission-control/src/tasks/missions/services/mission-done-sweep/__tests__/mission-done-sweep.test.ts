import type { TrackerSnapshot } from '@dash/integrations-core';
import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { RecordedTaskChanges } from '#src/tasks/__tests__/support/services/recorded-task-changes.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { StoredMissionDoneSweep } from '#src/tasks/missions/services/mission-done-sweep/mission-done-sweep.ts';
import { StoredMissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';

let world: InMemoryTaskWorld;
let records: InMemoryObjectiveRecords;
let sweep: StoredMissionDoneSweep;

/** Ada's synced objectives, and the missions over them. */
class SyncedObjectives {
  /** Syncs Ada's connection, with `overrides` on the item whose external id is `id`. */
  static async synced(
    id?: string,
    overrides: Partial<TrackerSnapshot['epics'][number]> = {},
  ): Promise<void> {
    const snapshot = ObjectivesFixtures.snapshot();
    const changed = <T extends { externalId: string }>(items: T[]): T[] =>
      items.map((item) =>
        item.externalId === id ? { ...item, ...overrides } : item,
      );
    await records.replace({
      connectionId: ownedId,
      records: TrackerRecords.from({
        ...snapshot,
        initiatives: snapshot.initiatives.map((initiative) =>
          initiative.externalId === id
            ? {
                ...initiative,
                state: overrides.state ?? initiative.state,
                stage: overrides.stage ?? initiative.stage,
              }
            : initiative,
        ),
        epics: changed(snapshot.epics),
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }

  static mission(objectiveId: string, scopeKind: 'epic' | 'initiative') {
    return TaskQueueing.queue(world, {
      kind: 'chat',
      mission: {
        objectiveId,
        scopeKind,
        scopeId: '12',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
        },
      },
    });
  }

  static stored(taskId: string) {
    return world.tasks.find(taskIds.ada, taskId);
  }
}

beforeEach(async () => {
  world = new InMemoryTaskWorld();
  records = new InMemoryObjectiveRecords();
  records.add(
    ObjectivesFixtures.target({
      connectionId: ownedId,
      connectedBy: taskIds.ada,
    }),
  );
  await SyncedObjectives.synced();
  const changes = new ListenedTaskChanges();
  changes.listen(new RecordedTaskChanges());
  sweep = new StoredMissionDoneSweep({
    missions: world.missionRunControls,
    objectives: records,
    stops: new StoredMissionRunControls({
      tasks: world.tasks,
      controls: world.missionRunControls,
      chatTasks: world.chatTasks,
      announcements: new ThreadedTaskAnnouncements({
        threads: world.threads,
        changes,
      }),
    }),
  });
});

describe.each([
  ['epic', 'E1'],
  ['initiative', 'PVT_launch'],
] as const)('StoredMissionDoneSweep over an %s', (scopeKind, id) => {
  it.each([
    { state: 'closed', stage: 'todo' },
    { state: 'open', stage: 'done' },
    { state: 'open', stage: 'wont_do' },
  ] as const)('stops its mission once it is %o', async (finished) => {
    const task = await SyncedObjectives.mission(id, scopeKind);
    await SyncedObjectives.synced(id, finished);

    expect(await sweep.run()).toBe(1);

    expect(await SyncedObjectives.stored(task.id)).toMatchObject({
      state: 'cancelled',
    });
  });

  it('leaves its mission alone while it is unfinished', async () => {
    const task = await SyncedObjectives.mission(id, scopeKind);

    expect(await sweep.run()).toBe(0);

    expect(await SyncedObjectives.stored(task.id)).toMatchObject({
      state: 'queued',
      stopRequestedAt: null,
    });
  });
});

describe('StoredMissionDoneSweep', () => {
  it('leaves a mission alone when its objective no longer syncs', async () => {
    const task = await SyncedObjectives.mission('E_gone', 'epic');

    expect(await sweep.run()).toBe(0);

    expect(await SyncedObjectives.stored(task.id)).toMatchObject({
      state: 'queued',
    });
  });

  it('asks the bench of a held mission to stop, and counts it once', async () => {
    const task = await SyncedObjectives.mission('E1', 'epic');
    await world.tasks.claim({
      benchId: taskIds.deskBench,
      taskId: task.id,
      now: fixedNow,
    });
    await SyncedObjectives.synced('E1', { state: 'closed' });

    expect(await sweep.run()).toBe(1);
    expect(await sweep.run()).toBe(0);

    const after = await SyncedObjectives.stored(task.id);
    expect(after).toMatchObject({ state: 'running' });
    expect(after?.stopRequestedAt).not.toBeNull();
  });
});
