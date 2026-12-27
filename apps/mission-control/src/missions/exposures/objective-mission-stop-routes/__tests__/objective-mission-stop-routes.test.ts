import { afterEach, describe, expect, it } from 'vitest';

import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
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

/** Mission Control whose stops act on real mission tasks held in memory. */
class MissionTasksServer {
  static async start(): Promise<InMemoryTaskWorld> {
    const world = new InMemoryTaskWorld();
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
    return world;
  }

  static queue(
    world: InMemoryTaskWorld,
    props: { workspaceId: string; ownerUserId: string; objectiveId?: string },
  ) {
    const { objectiveId = 'epicNode', ...placed } = props;
    return TaskQueueing.queue(world, {
      ...placed,
      kind: 'chat',
      benchId: null,
      mission: {
        objectiveId,
        scopeKind: 'epic',
        scopeId: '662',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
          sandbox: 'container',
        },
      },
    });
  }
}

const here = foundingWorkspaceId;
const elsewhere = otherWorkspaceId;

describe('POST /objectives/:id/mission/stop with mission tasks of the workspace', () => {
  it('stops a colleague’s mission in the active workspace', async () => {
    const world = await MissionTasksServer.start();
    const theirs = await MissionTasksServer.queue(world, {
      workspaceId: here,
      ownerUserId: taskIds.grace,
    });

    const response = await served.requestStop({ id: 'epicNode' });

    expect(MissionsHarness.stopOf(response).id).toBe(theirs.id);
  });

  it('stops the active workspace’s mission first, then the person’s own elsewhere', async () => {
    const world = await MissionTasksServer.start();
    const away = await MissionTasksServer.queue(world, {
      workspaceId: elsewhere,
      ownerUserId: served.ownerId(),
    });
    const active = await MissionTasksServer.queue(world, {
      workspaceId: here,
      ownerUserId: served.ownerId(),
    });

    const first = await served.requestStop({ id: 'epicNode' });
    const second = await served.requestStop({ id: 'epicNode' });

    expect(MissionsHarness.stopOf(first).id).toBe(active.id);
    expect(MissionsHarness.stopOf(second).id).toBe(away.id);
  });

  it('queues a stop for the active workspace’s session before touching one elsewhere', async () => {
    const world = await MissionTasksServer.start();
    const away = await MissionTasksServer.queue(world, {
      workspaceId: elsewhere,
      ownerUserId: served.ownerId(),
    });
    await served.keepStatus({});

    const response = await served.requestStop({ id: 'epicNode' });

    expect(MissionsHarness.stopOf(response).id).toBe(served.stops.all()[0]?.id);
    await expect(
      world.tasks.find({ workspaceId: elsewhere, taskId: away.id }),
    ).resolves.toEqual(away);
  });

  it('leaves a colleague’s mission in another workspace alone', async () => {
    const world = await MissionTasksServer.start();
    const theirs = await MissionTasksServer.queue(world, {
      workspaceId: elsewhere,
      ownerUserId: taskIds.grace,
    });

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(404);
    await expect(
      world.tasks.find({ workspaceId: elsewhere, taskId: theirs.id }),
    ).resolves.toEqual(theirs);
  });
});

describe('POST /objectives/:id/mission/stop when the workspace’s mission is complete', () => {
  it('stops the person’s own elsewhere when the workspace’s mission is complete', async () => {
    const world = await MissionTasksServer.start();
    const away = await MissionTasksServer.queue(world, {
      workspaceId: elsewhere,
      ownerUserId: served.ownerId(),
    });
    await served.keepStatus({ changes: { complete: true } });

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(202);
    expect(MissionsHarness.stopOf(response).id).toBe(away.id);
  });

  it('answers that the workspace’s mission is complete when the person has none elsewhere', async () => {
    await MissionTasksServer.start();
    await served.keepStatus({ changes: { complete: true } });

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({ code: 'MISSION_COMPLETE' });
    expect(served.stops.all()).toEqual([]);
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
        stopForObjective: async () => null,
        stopOwnForObjective: async () => ({
          taskId,
          requestedAt: new Date('2026-03-01T10:00:00.000Z'),
        }),
      },
    });
    await go();

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(202);
    expect(MissionsHarness.stopOf(response).id).toBe(taskId);
  });
});

describe('POST /objectives/:id/mission/stop on an epic of an initiative a colleague runs', () => {
  it('stops a colleague’s mission on the initiative that covers the epic', async () => {
    const world = await MissionTasksServer.start();
    const theirs = await MissionTasksServer.queue(world, {
      workspaceId: here,
      ownerUserId: taskIds.grace,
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
    expect(MissionsHarness.stopOf(response).id).toBe(theirs.id);
    await expect(
      world.tasks.find({ workspaceId: here, taskId: theirs.id }),
    ).resolves.toMatchObject({ state: 'cancelled' });
    expect(served.stops.all()).toEqual([]);
  });
});
