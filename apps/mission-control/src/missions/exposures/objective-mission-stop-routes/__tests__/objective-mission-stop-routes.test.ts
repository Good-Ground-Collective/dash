import { afterEach, describe, expect, it } from 'vitest';

import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { StoredMissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: MissionsHarness;

afterEach(async () => {
  await served.stop();
});

describe('POST /objectives/:id/mission/stop beside another member’s mission task', () => {
  it('answers 404 for an objective outside the workspace, stopping and queuing nothing', async () => {
    const world = new InMemoryTaskWorld();
    const mission = await TaskQueueing.queue(world, {
      kind: 'chat',
      ownerUserId: taskIds.grace,
      benchId: taskIds.graceBench,
      mission: {
        objectiveId: 'unknownNode',
        scopeKind: 'epic',
        scopeId: '12',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
        },
      },
    });
    served = await MissionsHarness.start({
      missionTasks: new StoredMissionRunControls({
        tasks: world.tasks,
        controls: world.missionRunControls,
        chatTasks: world.chatTasks,
        workspaces: world.workspaces,
        announcements: new ThreadedTaskAnnouncements({
          threads: world.threads,
          changes: new ListenedTaskChanges(),
        }),
      }),
    });

    const response = await served.requestStop({ id: 'unknownNode' });

    expect(response.statusCode).toBe(404);
    expect(served.stops.all()).toEqual([]);
    await expect(
      world.tasks.find({
        workspaceId: foundingWorkspaceId,
        taskId: mission.id,
      }),
    ).resolves.toEqual(mission);
  });
});

describe('POST /objectives/:id/mission/stop from a workspace the person has left', () => {
  it('answers 409 and queues and announces nothing', async () => {
    served = await MissionsHarness.start();
    await served.trackObjectives({
      provider: 'github',
      epics: [
        {
          nodeId: 'epicNode',
          url: 'https://github.com/example/widgets/issues/662',
        },
      ],
    });
    await served.keepStatus({ changes: { repository: 'example/widgets' } });
    const announced = served.eventsOf('mission.updated').length;
    served.accounts.tables.workspaceMember.splice(0);

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    expect(served.stops.all()).toEqual([]);
    expect(served.eventsOf('mission.updated')).toHaveLength(announced);
  });
});

/** The ways a session stops naming the mission task's workspace. */
class PersonElsewhere {
  static async leaves(): Promise<void> {
    served.accounts.tables.workspaceMember.splice(0);
  }

  static async switches(): Promise<void> {
    const { accounts, cookie } = served;
    const workspace = await accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: served.ownerId(),
    });
    await accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie }),
      workspaceId: workspace.id,
    });
  }
}

describe.each([
  { who: 'has left the workspace', go: PersonElsewhere.leaves },
  { who: 'has switched to another workspace', go: PersonElsewhere.switches },
])('POST /objectives/:id/mission/stop by someone who $who', ({ go }) => {
  it('still stops their own mission task', async () => {
    const taskId = '00000000-0000-4000-8000-0000000000aa';
    served = await MissionsHarness.start({
      missionTasks: {
        stopForObjective: async () => ({
          taskId,
          requestedAt: new Date('2026-03-01T10:00:00.000Z'),
        }),
        stopInWorkspace: async () => null,
      },
    });
    await go();

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(202);
    expect(MissionsHarness.stopOf(response).id).toBe(taskId);
  });
});

/** A mission Grace started on the tracked epic, and the stop routes over the task world that holds it. */
class ColleaguesMission {
  static async start(
    changes: { workspaceId?: string; objectiveId?: string } = {},
  ) {
    const world = new InMemoryTaskWorld();
    if (changes.workspaceId !== undefined) {
      await world.moveBench({
        benchId: taskIds.graceBench,
        workspaceId: changes.workspaceId,
      });
    }
    const { objectiveId = 'epicNode', ...placed } = changes;
    const mission = await TaskQueueing.queue(world, {
      kind: 'chat',
      ownerUserId: taskIds.grace,
      benchId: taskIds.graceBench,
      mission: {
        objectiveId,
        scopeKind: 'epic',
        scopeId: '662',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
        },
      },
      ...placed,
    });
    served = await MissionsHarness.start({
      missionTasks: new StoredMissionRunControls({
        tasks: world.tasks,
        controls: world.missionRunControls,
        chatTasks: world.chatTasks,
        workspaces: world.workspaces,
        announcements: new ThreadedTaskAnnouncements({
          threads: world.threads,
          changes: new ListenedTaskChanges(),
        }),
      }),
    });
    await served.trackObjectives({
      provider: 'github',
      epics: [
        {
          nodeId: 'epicNode',
          url: 'https://github.com/example/widgets/issues/662',
        },
      ],
    });
    const stored = () =>
      world.tasks.find({
        workspaceId: mission.workspaceId,
        taskId: mission.id,
      });
    return { mission, stored };
  }
}

describe('POST /objectives/:id/mission/stop on a colleague’s mission', () => {
  it('stops the workspace’s open mission, whoever started it', async () => {
    const { mission, stored } = await ColleaguesMission.start();

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(202);
    expect(MissionsHarness.stopOf(response).id).toBe(mission.id);
    await expect(stored()).resolves.toMatchObject({ state: 'cancelled' });
    expect(served.stops.all()).toEqual([]);
  });

  it('stops it on the initiative that covers the epic asked about', async () => {
    const { mission, stored } = await ColleaguesMission.start({
      objectiveId: 'roadmapNode',
    });
    await served.trackObjectives({
      provider: 'github',
      epics: [
        {
          nodeId: 'epicNode',
          url: 'https://github.com/example/widgets/issues/662',
        },
      ],
      initiatives: [
        {
          nodeId: 'roadmapNode',
          url: 'https://github.com/orgs/example/projects/4',
        },
      ],
      placements: [{ initiativeNodeId: 'roadmapNode', epicNodeId: 'epicNode' }],
    });
    await served.keepStatus({
      changes: {
        repository: 'example/widgets',
        scopeKind: 'initiative',
        scopeId: '4',
      },
    });

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(202);
    expect(MissionsHarness.stopOf(response).id).toBe(mission.id);
    await expect(stored()).resolves.toMatchObject({ state: 'cancelled' });
    expect(served.stops.all()).toEqual([]);
  });

  it('leaves another workspace’s mission on the same objective id', async () => {
    const { mission, stored } = await ColleaguesMission.start({
      workspaceId: taskIds.otherWorkspace,
    });

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(404);
    await expect(stored()).resolves.toEqual(mission);
  });
});
