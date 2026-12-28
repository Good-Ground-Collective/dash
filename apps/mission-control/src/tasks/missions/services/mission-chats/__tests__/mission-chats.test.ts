import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { StoredClaudeTokenLabels } from '#src/agent-profiles/services/claude-token-labels/claude-token-labels.ts';
import { characterHues } from '#src/auth/definitions/character-hues/character-hues.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { InMemoryMissionTasks } from '#src/tasks/__tests__/support/missions/in-memory-mission-tasks.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type {
  MissionTaskRepository,
  NewMission,
} from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import { StoredMissionChats } from '#src/tasks/missions/services/mission-chats/mission-chats.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const tokenId = '00000000-0000-4000-8000-0000000000a9';
const agentId = '00000000-0000-4000-8000-0000000000a3';
const asked = {
  readerUserId: taskIds.ada,
  workspaceId: foundingWorkspaceId,
  objectiveId: MissionFixtures.ASKED.objectiveId,
};

let world: InMemoryTaskWorld;
let missions: InMemoryMissionTasks;
let chats: StoredMissionChats;
let tokens: InMemoryClaudeTokens;
beforeEach(async () => {
  world = new InMemoryTaskWorld();
  missions = new InMemoryMissionTasks({ world });
  tokens = new InMemoryClaudeTokens();
  await tokens.create({
    id: tokenId,
    ownerUserId: taskIds.ada,
    label: 'Personal',
    sealedToken: 'sealed',
    lastFour: 'abcd',
  });
  chats = new StoredMissionChats({
    missions,
    tokens: new StoredClaudeTokenLabels({ tokens }),
    agents: {
      namesFor: async ({ workspaceId, agentProfileIds }) =>
        new Map(
          workspaceId === foundingWorkspaceId
            ? agentProfileIds
                .filter((id) => id === agentId)
                .map((id) => [id, 'Robin'])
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

  /** Reads the latest mission back with `changes` on its task, as the database would hold it. */
  static readsAs(
    changes: Partial<
      NonNullable<
        Awaited<ReturnType<MissionTaskRepository['latestForObjective']>>
      >
    >,
  ): void {
    const latest = missions.latestForObjective.bind(missions);
    vi.spyOn(missions, 'latestForObjective').mockImplementation(
      async (props) => {
        const task = await latest(props);
        return task === null ? null : { ...task, ...changes };
      },
    );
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
      network: 'internet',
      agentId,
      agentName: 'Robin',
      benchId: taskIds.deskBench,
      benchName: 'desk-bench',
      agentHue: characterHues.forIdentifier('Robin'),
      claudeTokenId: null,
      claudeTokenLabel: null,
      spendUsd: 0,
      ...MissionFixtures.ASKED.settings,
      pausedAt: null,
      pauseRequestedAt: null,
      stopRequestedAt: null,
    });
  });

  it('finds no mission in another workspace', async () => {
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
      agentHue: 'neutral',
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

  it('answers null for no mission and for another objective', async () => {
    await expect(chats.forObjective(asked)).resolves.toBeNull();

    await Missions.start();

    await expect(
      chats.forObjective({ ...asked, objectiveId: 'I_other' }),
    ).resolves.toBeNull();
  });
});

describe('StoredMissionChats token and spend', () => {
  it('names the token’s label and the cost recorded on the task', async () => {
    await Missions.start({ agentId, claudeTokenPinId: tokenId });
    Missions.readsAs({ costUsd: 1.25 });

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      agentHue: characterHues.forIdentifier('Robin'),
      claudeTokenLabel: 'Personal',
      spendUsd: 1.25,
    });
  });

  it('has no token once it was removed, as removal unpins it', async () => {
    await Missions.start({ claudeTokenPinId: tokenId });
    await tokens.remove({ ownerUserId: taskIds.ada, id: tokenId });
    Missions.readsAs({ claudeTokenPinId: null });

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      claudeTokenId: null,
      claudeTokenLabel: null,
    });
  });

  it('has no label when the token is removed mid-read', async () => {
    await Missions.start({ claudeTokenPinId: tokenId });
    await tokens.remove({ ownerUserId: taskIds.ada, id: tokenId });

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      claudeTokenId: tokenId,
      claudeTokenLabel: null,
    });
  });

  it('draws an agent whose profile is gone as neutral', async () => {
    await Missions.start({ agentId: taskIds.ada });

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      agentId: taskIds.ada,
      agentName: null,
      agentHue: 'neutral',
    });
  });
});

describe('StoredMissionChats read by a colleague', () => {
  it('answers the workspace’s mission, with the token for its starter alone', async () => {
    const started = await Missions.start({ claudeTokenPinId: tokenId });

    await expect(chats.forObjective(asked)).resolves.toMatchObject({
      claudeTokenId: tokenId,
      claudeTokenLabel: 'Personal',
    });
    await expect(
      chats.forObjective({ ...asked, readerUserId: taskIds.grace }),
    ).resolves.toMatchObject({
      ...started,
      claudeTokenId: null,
      claudeTokenLabel: null,
    });
  });
});
