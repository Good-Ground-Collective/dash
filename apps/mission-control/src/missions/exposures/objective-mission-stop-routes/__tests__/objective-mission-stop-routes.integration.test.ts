import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { MissionStatusFixtures } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { missionStopExpiryMilliseconds } from '#src/missions/contracts/mission-stop.ts';
import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

let served: MissionsHarness;
let benchKey: string;

beforeEach(async () => {
  served = await MissionsHarness.start();
  benchKey = await served.keyFor(bench);
  await served.trackObjectives({
    provider: 'github',
    epics: [
      {
        nodeId: 'epicNode',
        url: 'https://github.com/example/widgets/issues/662',
      },
    ],
  });
});

afterEach(async () => {
  await served.stop();
});

describe('POST /objectives/:id/mission/stop access', () => {
  it('answers 401 without a session', async () => {
    await served.reportMission({ authorization: benchKey });

    const response = await served.requestStop({ id: 'epicNode', cookie: null });

    expect(response.statusCode).toBe(401);
    expect(served.stops.all()).toEqual([]);
  });

  it('answers 403 from an origin that is not Dash’s', async () => {
    await served.reportMission({ authorization: benchKey });

    const response = await served.requestStop({
      id: 'epicNode',
      headers: { origin: 'https://elsewhere.example' },
    });

    expect(response.statusCode).toBe(403);
    expect(served.stops.all()).toEqual([]);
  });

  it('answers 404 for an objective the person has not got', async () => {
    const response = await served.requestStop({ id: 'unknownNode' });

    expect(response.statusCode).toBe(404);
  });
});

describe('POST /objectives/:id/mission/stop refusals', () => {
  it('answers 404 when no mission has reported over the objective', async () => {
    await served.keepStatus({ workspaceId: otherWorkspaceId });

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(404);
    expect(response.body).toMatchObject({ code: 'MISSION_NOT_FOUND' });
    expect(served.stops.all()).toEqual([]);
  });

  it('answers 409 when the mission is complete', async () => {
    await served.reportMission({ authorization: benchKey, complete: true });
    const reported = served.eventsOf('mission.updated').length;

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({ code: 'MISSION_COMPLETE' });
    expect(served.stops.all()).toEqual([]);
    expect(served.eventsOf('mission.updated')).toHaveLength(reported);
  });
});

describe('POST /objectives/:id/mission/stop queuing', () => {
  it('queues one agent.stop for the session, addressed to the reporting key, and announces it', async () => {
    await served.reportMission({ authorization: benchKey });
    const reported = served.eventsOf('mission.updated').length;

    const response = await served.requestStop({ id: 'epicNode' });

    const [stop] = served.stops.all();
    expect(response.statusCode).toBe(202);
    expect(MissionsHarness.stopOf(response)).toEqual({
      id: stop?.id,
      requestedAt: stop?.requestedAt.toISOString(),
    });
    expect(stop).toMatchObject({
      sessionId: MissionStatusFixtures.SESSION,
      requestedByUserId: served.ownerId(),
      repository: 'example/widgets',
      scopeKind: 'epic',
      scopeId: '662',
      deliveredAt: null,
      message: {
        schemaVersion: '1.0',
        kind: 'agent.stop',
        id: stop?.id,
        payload: { sessionId: MissionStatusFixtures.SESSION },
      },
    });
    expect(served.eventsOf('mission.updated').slice(reported)).toEqual([
      {
        type: 'mission.updated',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { repository: 'example/widgets', kind: 'epic', id: '662' },
      },
    ]);
  });

  it('answers the pending stop to a second request without queuing or announcing another', async () => {
    await served.reportMission({ authorization: benchKey });
    const first = await served.requestStop({ id: 'epicNode' });
    const announced = served.eventsOf('mission.updated').length;

    const second = await served.requestStop({ id: 'epicNode' });

    expect(second).toEqual(first);
    expect(served.stops.all()).toHaveLength(1);
    expect(served.eventsOf('mission.updated')).toHaveLength(announced);
  });

  it('shows the pending stop on the mission read', async () => {
    await served.reportMission({ authorization: benchKey });
    const requested = await served.requestStop({ id: 'epicNode' });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toMatchObject({
      mission: {
        stop: {
          requestedAt: MissionsHarness.stopOf(requested).requestedAt,
          deliveredAt: null,
          expiredAt: null,
        },
      },
    });
  });
});

describe('mission stops that waited past the expiry bound', () => {
  it('shows a stop as expired, not pending', async () => {
    await served.reportMission({ authorization: benchKey });
    const requested = await served.requestStop({ id: 'epicNode' });
    const { requestedAt } = MissionsHarness.stopOf(requested);

    served.clock.advance(missionStopExpiryMilliseconds + 60_000);
    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toMatchObject({
      mission: {
        stop: {
          requestedAt,
          deliveredAt: null,
          expiredAt: new Date(
            new Date(requestedAt).getTime() + missionStopExpiryMilliseconds,
          ).toISOString(),
        },
      },
    });
  });

  it('queues a new stop for a session whose earlier stop expired', async () => {
    await served.reportMission({ authorization: benchKey });
    const first = await served.requestStop({ id: 'epicNode' });
    served.clock.advance(missionStopExpiryMilliseconds + 60_000);

    const second = await served.requestStop({ id: 'epicNode' });

    expect(second.statusCode).toBe(202);
    expect(MissionsHarness.stopOf(second).id).not.toBe(
      MissionsHarness.stopOf(first).id,
    );
    expect(served.stops.all()).toHaveLength(2);
  });
});

describe('POST /objectives/:id/mission/stop with a mission task', () => {
  const taskId = '00000000-0000-4000-8000-0000000000aa';
  const requestedAt = new Date('2026-03-01T10:00:00.000Z');

  it('stops the task and queues no agent.stop for the reported session', async () => {
    const asked: object[] = [];
    await served.stop();
    served = await MissionsHarness.start({
      missionTasks: {
        stopForObjective: async (props) => {
          asked.push(props);
          return { taskId, requestedAt };
        },
        stopOwnForObjective: async () => null,
      },
    });

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(202);
    expect(MissionsHarness.stopOf(response)).toEqual({
      id: taskId,
      requestedAt: requestedAt.toISOString(),
    });
    expect(asked).toMatchObject([
      { workspaceId: foundingWorkspaceId, objectiveId: 'epicNode' },
    ]);
    expect(served.stops.all()).toEqual([]);
  });
});

describe('POST /objectives/:id/mission/stop on an epic covered by an initiative', () => {
  const trackCovered = async () => {
    await served.trackObjectives({
      provider: 'github',
      epics: [
        {
          nodeId: 'coveredEpic',
          url: 'https://github.com/example/widgets/issues/700',
        },
      ],
      initiatives: [
        {
          nodeId: 'roadmap',
          url: 'https://github.com/orgs/example/projects/4',
        },
      ],
      placements: [{ initiativeNodeId: 'roadmap', epicNodeId: 'coveredEpic' }],
    });
    await served.keepStatus({
      changes: {
        repository: 'example/widgets',
        scopeKind: 'initiative',
        scopeId: '4',
      },
    });
  };

  it('queues the stop for the whole initiative’s session', async () => {
    await trackCovered();

    const response = await served.requestStop({ id: 'coveredEpic' });

    expect(response.statusCode).toBe(202);
    expect(served.stops.all()).toMatchObject([
      { scopeKind: 'initiative', scopeId: '4' },
    ]);
  });

  it('stops the initiative’s mission task when it has one', async () => {
    const taskId = '00000000-0000-4000-8000-0000000000bb';
    await served.stop();
    served = await MissionsHarness.start({
      missionTasks: {
        stopForObjective: async ({ objectiveId }) =>
          objectiveId === 'roadmap'
            ? { taskId, requestedAt: new Date('2026-03-01T10:00:00.000Z') }
            : null,
        stopOwnForObjective: async () => null,
      },
    });
    await trackCovered();

    const response = await served.requestStop({ id: 'coveredEpic' });

    expect(MissionsHarness.stopOf(response).id).toBe(taskId);
    expect(served.stops.all()).toEqual([]);
  });
});
