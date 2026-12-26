import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { InMemoryMissionTasks } from '#src/tasks/__tests__/support/missions/in-memory-mission-tasks.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { NewMission } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import { StoredMissionChats } from '#src/tasks/missions/services/mission-chats/mission-chats.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const agentId = '00000000-0000-4000-8000-0000000000a3';
const asked = {
  readerUserId: taskIds.ada,
  workspaceId: foundingWorkspaceId,
  objectiveId: MissionFixtures.ASKED.objectiveId,
};

let world: InMemoryTaskWorld;
let missions: InMemoryMissionTasks;
let chats: StoredMissionChats;
beforeEach(() => {
  world = new InMemoryTaskWorld();
  missions = new InMemoryMissionTasks({ world });
  chats = new StoredMissionChats({
    missions,
    agents: {
      namesFor: async ({ workspaceId, agentProfileIds }) =>
        new Map(
          workspaceId === foundingWorkspaceId
            ? agentProfileIds.map((id) => [id, 'Robin'])
            : [],
        ),
    },
  });
});

class Missions {
  static async start(
    changes: Partial<NewMission['task']> = {},
  ): Promise<{ threadId: string; taskId: string }> {
    const started = await missions.start(MissionFixtures.newMission(changes));
    if (started.kind !== 'started') {
      throw new TypeError(`The start came to ${started.kind}, wanted started`);
    }
    return { threadId: started.thread.id, taskId: started.task.id };
  }

  static async end(taskId: string, seconds: number): Promise<void> {
    await world.tasks.cancelQueued({
      workspaceId: foundingWorkspaceId,
      taskId,
      now: TaskFixtures.after(seconds),
    });
  }
}

describe('StoredMissionChats', () => {
  it('names the open mission’s thread, agent, bench and settings', async () => {
    const started = await Missions.start({ agentId });

    await expect(chats.forObjective(asked)).resolves.toEqual({
      ...started,
      state: 'queued',
      agentId,
      agentName: 'Robin',
      benchId: taskIds.deskBench,
      benchName: 'desk-bench',
      claudeTokenId: null,
      ...MissionFixtures.ASKED.settings,
      pausedAt: null,
      pauseRequestedAt: null,
      stopRequestedAt: null,
    });
  });

  it('names the token the starter chose to the starter alone', async () => {
    const claudeTokenPinId = '00000000-0000-4000-8000-0000000000c1';
    await Missions.start({ agentId, claudeTokenPinId });

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      claudeTokenId: claudeTokenPinId,
    });
    await expect(
      chats.forObjective({ ...asked, readerUserId: taskIds.grace }),
    ).resolves.toMatchObject({ claudeTokenId: null });
  });

  it('finds no mission for the same person in another workspace', async () => {
    await Missions.start({ agentId });

    await expect(
      chats.forObjective({ ...asked, workspaceId: taskIds.otherWorkspace }),
    ).resolves.toBeNull();
  });

  it('answers when the open mission was paused and asked to stop', async () => {
    const { taskId } = await Missions.start();
    const now = TaskFixtures.after(5);
    await world.missionRunControls.pause({
      workspaceId: foundingWorkspaceId,
      taskId,
      now,
    });

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      agentId: null,
      agentName: null,
      pausedAt: now.toISOString(),
    });

    await world.missionRunControls.requestStop({
      workspaceId: foundingWorkspaceId,
      taskId,
      now,
    });

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      stopRequestedAt: now.toISOString(),
    });
  });
});

describe('StoredMissionChats with several missions or none', () => {
  it('prefers the open mission over an ended one', async () => {
    await Missions.end((await Missions.start()).taskId, 1);
    const open = await Missions.start();

    await expect(chats.forObjective(asked)).resolves.toMatchObject(open);
  });

  it('answers the mission that ended last when none is open', async () => {
    await Missions.end((await Missions.start()).taskId, 1);
    const last = await Missions.start();
    await Missions.end(last.taskId, 2);

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      ...last,
      state: 'cancelled',
    });
  });

  it('answers the later queued of two missions that ended together', async () => {
    await Missions.end((await Missions.start()).taskId, 2);
    const later = await Missions.start({ queuedAt: TaskFixtures.after(1) });
    await Missions.end(later.taskId, 2);

    await expect(chats.forObjective(asked)).resolves.toMatchObject(later);
  });

  it('answers a colleague, and null for no mission or another objective', async () => {
    await expect(chats.forObjective(asked)).resolves.toBeNull();

    const started = await Missions.start();

    await expect(
      chats.forObjective({ ...asked, readerUserId: taskIds.grace }),
    ).resolves.toMatchObject(started);
    await expect(
      chats.forObjective({ ...asked, objectiveId: 'I_other' }),
    ).resolves.toBeNull();
  });
});
