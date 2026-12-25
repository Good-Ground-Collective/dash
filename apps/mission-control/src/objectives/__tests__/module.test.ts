import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  linusId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';
import {
  launchRefinement,
  ServedStatusStages,
} from '#src/objectives/exposures/status-stage-routes/__tests__/support/served-status-stages.ts';

Served.install();

const statusStages = new ServedStatusStages();

class Requests {
  static async get(
    harness: ObjectivesHarness,
    url: string,
    userId: string,
  ): Promise<number> {
    const response = await (
      await harness.start()
    ).inject({ url, headers: ObjectivesHarness.cookie(userId) });
    return response.statusCode;
  }

  static async park(harness: ObjectivesHarness, userId: string) {
    return (await harness.start()).inject({
      method: 'PATCH',
      url: '/objectives/PVT_billing/overlay',
      headers: ObjectivesHarness.cookie(userId),
      payload: { parked: true },
    });
  }

  static reads(harness: ObjectivesHarness, userId: string) {
    return Promise.all(
      [
        '/objectives/PVT_launch',
        '/objectives/E1',
        '/objectives/PVT_launch/detail',
        '/objectives/PVT_launch/activity',
      ].map((url) => Requests.get(harness, url, userId)),
    );
  }
}

describe('a member who connected nothing', () => {
  it('sees the workspace’s objectives, one of them, its detail and its activity', async () => {
    const harness = await Served.synced();

    const listed = await Served.objectives(harness, '', linusId);

    expect(Served.titles(listed)).toEqual(['Launch', 'Billing', 'Docs']);
    expect(listed.connections.map(({ id }) => id)).toEqual([ownedId]);
    expect(await Requests.reads(harness, linusId)).toEqual([
      200, 200, 200, 200,
    ]);
  });

  it('parks one of them for themselves', async () => {
    const harness = await Served.synced();

    const response = await Requests.park(harness, linusId);

    expect(response.statusCode).toBe(200);
    expect([...harness.overlays.stored.keys()]).toEqual([
      `${linusId}/PVT_billing`,
    ]);
  });

  it('reads the workspace’s status stages and may not change them', async () => {
    const harness = await statusStages.harness();

    const read = await ServedStatusStages.request({
      harness,
      method: 'GET',
      userId: linusId,
    });
    const changed = await ServedStatusStages.request({
      harness,
      method: 'PUT',
      userId: linusId,
      body: { ...launchRefinement, stage: 'review' },
    });

    expect([read.statusCode, changed.statusCode]).toEqual([200, 403]);
    expect(ServedStatusStages.storedStages(harness)).toEqual(['todo', 'todo']);
    await statusStages.stop();
  });
});

describe('a member of another workspace', () => {
  it('gets an empty list and 404 for every objective of this one', async () => {
    const harness = await Served.synced();

    const listed = await Served.objectives(harness, '', graceId);
    const parked = await Requests.park(harness, graceId);

    expect(listed).toEqual({ connections: [], initiatives: [] });
    expect(await Requests.reads(harness, graceId)).toEqual([
      404, 404, 404, 404,
    ]);
    expect(parked.statusCode).toBe(404);
    expect(harness.overlays.stored.size).toBe(0);
  });
});

describe('a person who left the workspace their session is in', () => {
  it('is answered 409', async () => {
    const harness = await Served.synced();
    harness.leave({ userId: adaId });

    expect([
      await Requests.get(harness, '/objectives', adaId),
      await Requests.get(harness, '/objectives/orphans', adaId),
      await Requests.get(harness, '/objectives/status-stages', adaId),
    ]).toEqual([409, 409, 409]);
  });
});
