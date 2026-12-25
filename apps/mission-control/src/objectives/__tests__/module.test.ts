import { describe, expect, it } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import {
  adaId,
  fixedNow,
  graceId,
  linusId,
  ObjectivesFixtures,
  otherWorkspaceId,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';
import {
  launchRefinement,
  ServedStatusStages,
} from '#src/objectives/exposures/status-stage-routes/__tests__/support/served-status-stages.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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

  /** Every live event published from now on. */
  static published(harness: ObjectivesHarness): LiveEvent[] {
    const published: LiveEvent[] = [];
    harness.liveEvents.subscribe((event) => published.push(event));
    return published;
  }

  static overlayChanged(nodeId: string): LiveEvent {
    return {
      type: 'objectives.overlay-changed',
      audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
      data: { nodeId },
    };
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

  it('parks one of them for the whole workspace', async () => {
    const harness = await Served.synced();

    const response = await Requests.park(harness, linusId);

    expect(response.statusCode).toBe(200);
    expect([...harness.overlays.stored.keys()]).toEqual([
      `${foundingWorkspaceId}/PVT_billing`,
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

  it('can neither edit an overlay nor list or resolve an orphan', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);
    harness.leave({ userId: adaId });

    const refused = [
      await Served.patch(harness, 'PVT_docs', { parked: true }),
      await (
        await harness.start()
      ).inject({
        url: '/objectives/orphans',
        headers: ObjectivesHarness.cookie(adaId),
      }),
      await Served.resolve(harness, 'PVT_gone', { action: 'delete' }),
    ];

    expect(
      refused.map((response) => [response.statusCode, response.json().code]),
    ).toEqual(Array(3).fill([409, 'NO_ACTIVE_WORKSPACE']));
    expect([...harness.overlays.stored.keys()]).toEqual([
      `${foundingWorkspaceId}/PVT_gone`,
    ]);
  });
});

describe('two members of one workspace', () => {
  it('read and edit one overlay', async () => {
    const harness = await Served.synced();

    await Served.patch(harness, 'PVT_docs', { priority: 'P1' });
    const read = await Served.objective(harness, 'PVT_docs', linusId);
    await Served.patch(harness, 'PVT_docs', { priority: 'P3' }, linusId);
    const reread = await Served.objective(harness, 'PVT_docs');

    expect(read.json().objective.priority).toEqual({
      value: 'P1',
      source: 'dash',
    });
    expect(reread.json().objective.priority).toEqual({
      value: 'P3',
      source: 'dash',
    });
    expect(harness.overlays.stored.size).toBe(1);
  });
});

describe('another workspace’s overlays and orphans', () => {
  it.each([
    ['delete', { action: 'delete' }],
    ['keep', { action: 'keep' }],
    ['reparent', { action: 'reparent', targetNodeId: 'PVT_docs' }],
  ])('are not found to %s, and stay as they were', async (_label, payload) => {
    const harness = await Served.synced();
    await Served.orphan(harness);
    const before = await Served.orphaned(harness);

    const response = await Served.resolve(
      harness,
      'PVT_gone',
      payload,
      graceId,
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'ORPHAN_NOT_FOUND' });
    expect(await Served.orphaned(harness)).toEqual(before);
    expect([...harness.overlays.stored.keys()]).toEqual([
      `${foundingWorkspaceId}/PVT_gone`,
    ]);
  });

  it('keep their own values for a node both workspaces hold', async () => {
    const harness = await Served.synced();
    harness.records.add(
      ObjectivesFixtures.target({
        connectionId: personalId,
        workspaceId: otherWorkspaceId,
      }),
    );
    await harness.records.replace({
      connectionId: personalId,
      records: TrackerRecords.from(ObjectivesFixtures.snapshot()),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });

    await Served.patch(harness, 'PVT_docs', { priority: 'P1' });
    await Served.patch(harness, 'PVT_docs', { priority: 'P3' }, graceId);
    const ours = await Served.objective(harness, 'PVT_docs');
    const theirs = await Served.objective(harness, 'PVT_docs', graceId);

    expect(ours.json().objective.priority.value).toBe('P1');
    expect(theirs.json().objective.priority.value).toBe('P3');
  });
});

describe('the live event for a changed overlay', () => {
  it.each([
    ['delete', { action: 'delete' }, 'PVT_gone'],
    ['keep', { action: 'keep' }, 'PVT_gone'],
    ['move', { action: 'reparent', targetNodeId: 'PVT_docs' }, 'PVT_docs'],
  ])(
    'reaches the workspace after a %s of an orphan',
    async (_label, payload, nodeId) => {
      const harness = await Served.synced();
      await Served.orphan(harness);
      const published = Requests.published(harness);

      await Served.resolve(harness, 'PVT_gone', payload);

      expect(published).toEqual([Requests.overlayChanged(nodeId)]);
    },
  );

  it('reaches the workspace after a save', async () => {
    const harness = await Served.synced();
    const published = Requests.published(harness);

    await Served.patch(harness, 'PVT_docs', { parked: true });

    expect(published).toEqual([Requests.overlayChanged('PVT_docs')]);
  });

  it('is not sent for a refused save or resolve', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);
    await Served.patch(harness, 'PVT_docs', { parked: true });
    const published = Requests.published(harness);

    const refused = [
      await Served.patch(harness, 'PVT_launch', { dueDate: '2027-01-01' }),
      await Served.patch(harness, 'PVT_docs', { parked: false }, graceId),
      await Served.resolve(harness, 'PVT_docs', { action: 'keep' }),
      await Served.resolve(harness, 'PVT_gone', {
        action: 'reparent',
        targetNodeId: 'PVT_docs',
      }),
    ];

    expect(refused.map(({ statusCode }) => statusCode)).toEqual([
      409, 404, 404, 409,
    ]);
    expect(published).toEqual([]);
  });
});
