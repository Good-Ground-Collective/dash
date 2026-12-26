import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MissionRunFixtures } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-fixtures.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { StoredMissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

let services: TaskServicesWorld;
let controls: StoredMissionRunControls;
beforeEach(() => {
  services = new TaskServicesWorld();
  services.startClock();
  const { tasks, chatTasks, threads, missionRunControls } = services.world;
  controls = new StoredMissionRunControls({
    tasks,
    chatTasks,
    controls: missionRunControls,
    workspaces: services.world.workspaces,
    announcements: new ThreadedTaskAnnouncements({
      threads,
      changes: services.changes,
    }),
  });
});
afterEach(() => {
  vi.useRealTimers();
});

const benchId = taskIds.deskBench;
const stop = { userId: taskIds.ada, objectiveId: 'I_epic' };

describe('StoredMissionRunControls stopForObjective', () => {
  it('cancels a queued mission and announces it once', async () => {
    const task = await MissionRunFixtures.queued(services.world);
    const heard = services.heard.changes.length;

    await expect(controls.stopForObjective(stop)).resolves.toEqual({
      taskId: task.id,
      requestedAt: new Date(),
    });

    expect(await services.stored(task.id)).toMatchObject({
      state: 'cancelled',
      stopRequestedAt: new Date(),
    });
    expect(services.heard.changes).toHaveLength(heard + 1);
  });

  it('records the stop on a held mission and leaves it held', async () => {
    const { task } = await services.missionClaimed();
    const heard = services.heard.changes.length;

    await controls.stopForObjective(stop);
    await controls.stopForObjective(stop);

    expect(await services.stored(task.id)).toMatchObject({
      state: 'running',
      stopRequestedAt: new Date(),
    });
    expect(services.heard.changes).toHaveLength(heard + 1);
  });

  it('answers null for an objective with no open mission', async () => {
    await expect(controls.stopForObjective(stop)).resolves.toBeNull();
    expect(services.heard.changes).toHaveLength(0);
  });
});

describe('a bench releasing a mission asked to stop', () => {
  it('ends it, answering the bench, even with an owner message waiting', async () => {
    const { task, claimId } = await services.missionClaimed();
    await services.said(task.id, 'One more thing');
    await controls.stopForObjective(stop);
    const heard = services.heard.changes.length;

    await expect(
      services.benchQueue.update({
        benchId,
        taskId: task.id,
        claimId,
        state: 'resumable',
      }),
    ).resolves.toMatchObject({ cancelRequested: false });

    expect(await services.stored(task.id)).toMatchObject({
      state: 'cancelled',
      endedAt: new Date(),
      resumableAt: null,
    });
    expect(services.heard.changes).toHaveLength(heard + 1);
  });
});
