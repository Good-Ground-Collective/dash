import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  agent,
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { MissionStatusFixtures } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: MissionsHarness;
let benchKey: string;
let stopId: string;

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
  await served.reportMission({ authorization: benchKey });
  stopId = MissionsHarness.stopOf(
    await served.requestStop({ id: 'epicNode' }),
  ).id;
});

afterEach(async () => {
  await served.stop();
});

describe('GET /api/agents/:reporterName/mailbox/stops', () => {
  it('hands the reporting key its pending agent.stop envelopes until they are acknowledged', async () => {
    const first = await served.fetchStops({
      reporterName: 'studio-mac',
      authorization: benchKey,
    });
    const again = await served.fetchStops({
      reporterName: 'any-name',
      authorization: benchKey,
    });

    const [stop] = served.stops.all();
    expect(first.statusCode).toBe(200);
    expect(first.body).toEqual({
      stops: [
        {
          schemaVersion: '1.0',
          kind: 'agent.stop',
          id: stopId,
          emittedAt: stop?.message.emittedAt,
          payload: { sessionId: MissionStatusFixtures.SESSION },
        },
      ],
    });
    expect(again.body).toEqual(first.body);
  });

  it('hands another key none of them', async () => {
    const otherKey = await served.keyFor(otherBench);

    const response = await served.fetchStops({
      reporterName: 'other-mac',
      authorization: otherKey,
    });

    expect(response).toEqual({ statusCode: 200, body: { stops: [] } });
  });

  it('answers 401 without a key and 403 for an agent key fetching as another name', async () => {
    const agentKey = await served.keyFor(agent);

    const anonymous = await served.fetchStops({
      reporterName: 'studio-mac',
      authorization: '',
    });
    const mismatched = await served.fetchStops({
      reporterName: 'someone-else',
      authorization: agentKey,
    });

    expect(anonymous.statusCode).toBe(401);
    expect(mismatched.statusCode).toBe(403);
    expect(mismatched.body).toMatchObject({ code: 'AGENT_MISMATCH' });
  });
});

describe('POST /api/agents/:reporterName/mailbox/stops/ack', () => {
  it('marks the key’s stops delivered, ignores the rest, and announces the delivery', async () => {
    const unknown = '00000000-0000-4000-8000-0000000000ff';
    const announced = served.eventsOf('mission.updated').length;

    const response = await served.acknowledgeStops({
      reporterName: 'studio-mac',
      authorization: benchKey,
      stopIds: [stopId, unknown],
    });

    expect(response).toEqual({
      statusCode: 200,
      body: { delivered: [stopId], ignoredIds: [unknown] },
    });
    expect(served.eventsOf('mission.updated').slice(announced)).toEqual([
      {
        type: 'mission.updated',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { repository: 'example/widgets', kind: 'epic', id: '662' },
      },
    ]);
    expect(
      await served.fetchStops({
        reporterName: 'studio-mac',
        authorization: benchKey,
      }),
    ).toEqual({ statusCode: 200, body: { stops: [] } });
  });

  it('shows when the stop was delivered on the mission read', async () => {
    await served.acknowledgeStops({
      reporterName: 'studio-mac',
      authorization: benchKey,
      stopIds: [stopId],
    });

    const response = await served.objectiveMission({ id: 'epicNode' });

    const [stop] = served.stops.all();
    expect(response.body).toMatchObject({
      mission: {
        stop: {
          requestedAt: stop?.requestedAt.toISOString(),
          deliveredAt: stop?.deliveredAt?.toISOString(),
        },
      },
    });
    expect(stop?.deliveredAt).toBeInstanceOf(Date);
  });
});

describe('POST /api/agents/:reporterName/mailbox/stops/ack refusals', () => {
  it('leaves another key’s stops pending and announces nothing', async () => {
    const otherKey = await served.keyFor(otherBench);
    const announced = served.eventsOf('mission.updated').length;

    const response = await served.acknowledgeStops({
      reporterName: 'other-mac',
      authorization: otherKey,
      stopIds: [stopId],
    });

    expect(response.body).toEqual({ delivered: [], ignoredIds: [stopId] });
    expect(served.eventsOf('mission.updated')).toHaveLength(announced);
    expect(served.stops.all()[0]?.deliveredAt).toBeNull();
  });

  it('refuses an acknowledgement that names no stops', async () => {
    const response = await served.acknowledgeStops({
      reporterName: 'studio-mac',
      authorization: benchKey,
      stopIds: [],
    });

    expect(response.statusCode).toBe(400);
  });
});
