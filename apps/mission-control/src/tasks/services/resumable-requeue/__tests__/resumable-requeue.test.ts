import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { StoredMissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Ada's missions on her desk bench, and her controls over them. */
class HeldMissions {
  static async released(props: { taskId: string; claimId: string }) {
    await services.benchQueue.update({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      ...props,
      state: 'resumable',
      sessionId: 'session-1',
    });
    return services.stored(props.taskId);
  }

  static controls() {
    return new StoredMissionRunControls({
      tasks: services.world.tasks,
      controls: services.world.missionRunControls,
      chatTasks: services.world.chatTasks,
      workspaces: services.world.workspaces,
      announcements: new ThreadedTaskAnnouncements({
        threads: services.world.threads,
        changes: services.changes,
      }),
    });
  }

  /** Ada pauses the held mission and its bench hears of it. */
  static async paused() {
    const { task, claimId } = await services.missionClaimed();
    const request = {
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
    };
    await HeldMissions.controls().pause(request);
    await services.world.missionRunControls.take({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      claimId,
      now: services.clock.now(),
    });
    return { task, claimId, request };
  }
}

describe('a mission its bench reports resumable', () => {
  it('is queued again with no owner message', async () => {
    const { task, claimId } = await services.missionClaimed();

    expect(
      await HeldMissions.released({ taskId: task.id, claimId }),
    ).toMatchObject({
      state: 'queued',
      sessionId: 'session-1',
      claimId: null,
    });
  });

  it('is cancelled, not queued, when asked to stop', async () => {
    const { task, claimId } = await services.missionClaimed();
    await HeldMissions.controls().stop({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
    });

    expect(
      await HeldMissions.released({ taskId: task.id, claimId }),
    ).toMatchObject({
      state: 'cancelled',
    });
  });

  it('is cancelled, not queued or left resumable, when a cancel waits', async () => {
    const { task, claimId } = await services.missionClaimed();
    await services.world.tasks.requestCancel({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      now: services.clock.now(),
    });

    expect(
      await HeldMissions.released({ taskId: task.id, claimId }),
    ).toMatchObject({
      state: 'cancelled',
      endedAt: services.clock.now(),
      resumableAt: null,
    });
  });
});

describe('a paused mission its bench reports resumable', () => {
  it('stays resumable while paused, and is queued when resumed', async () => {
    const { task, claimId, request } = await HeldMissions.paused();

    expect(
      await HeldMissions.released({ taskId: task.id, claimId }),
    ).toMatchObject({
      state: 'resumable',
    });

    await HeldMissions.controls().resume(request);
    expect(await services.stored(task.id)).toMatchObject({ state: 'queued' });
  });

  it('stays resumable on a pause its bench never took, until resumed', async () => {
    const { task, claimId } = await services.missionClaimed();
    const request = {
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
    };
    await HeldMissions.controls().pause(request);

    expect(
      await HeldMissions.released({ taskId: task.id, claimId }),
    ).toMatchObject({
      state: 'resumable',
      pauseRequestedAt: null,
      pausedAt: services.clock.now(),
    });

    await HeldMissions.controls().resume(request);
    expect(await services.stored(task.id)).toMatchObject({
      state: 'queued',
      pausedAt: null,
    });
  });

  it('is queued when a resume its bench never heard waits', async () => {
    const { task, claimId, request } = await HeldMissions.paused();
    await HeldMissions.controls().resume(request);

    expect(
      await HeldMissions.released({ taskId: task.id, claimId }),
    ).toMatchObject({
      state: 'queued',
    });
  });
});

describe('a plain chat its bench reports resumable', () => {
  it('waits for an owner message', async () => {
    const { task, claimId } = await services.chatClaimed();

    expect(
      await HeldMissions.released({ taskId: task.id, claimId }),
    ).toMatchObject({
      state: 'resumable',
    });
  });
});
