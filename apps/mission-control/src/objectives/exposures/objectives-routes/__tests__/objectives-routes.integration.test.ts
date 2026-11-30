import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import type { Overlay } from '#src/objectives/contracts/objectives.ts';
import { orphanedObjectivesSchema } from '#src/objectives/contracts/orphaned-objectives.ts';

/** A request body as a client might send it, valid or not. */
type SentBody = Readonly<Record<string, string | number | boolean | null>>;

const running: ObjectivesHarness[] = [];

class Served {
  static async synced(): Promise<ObjectivesHarness> {
    const harness = await new ObjectivesHarness().sync();
    running.push(harness);
    return harness;
  }

  static async patch(
    harness: ObjectivesHarness,
    id: string,
    payload: SentBody,
  ) {
    return (await harness.start()).inject({
      method: 'PATCH',
      url: `/objectives/${id}/overlay`,
      headers: {
        ...ObjectivesHarness.cookie(adaId),
        'content-type': 'application/json',
      },
      payload: JSON.stringify(payload),
    });
  }

  static async resolve(
    harness: ObjectivesHarness,
    nodeId: string,
    payload: SentBody,
    userId = adaId,
  ) {
    return (await harness.start()).inject({
      method: 'POST',
      url: `/objectives/orphans/${nodeId}/resolve`,
      headers: {
        ...ObjectivesHarness.cookie(userId),
        'content-type': 'application/json',
      },
      payload: JSON.stringify(payload),
    });
  }

  static async orphaned(harness: ObjectivesHarness, userId = adaId) {
    const response = await (
      await harness.start()
    ).inject({
      url: '/objectives/orphans',
      headers: ObjectivesHarness.cookie(userId),
    });
    expect(response.statusCode).toBe(200);
    return orphanedObjectivesSchema.parse(response.json()).orphans;
  }

  static async orphan(
    harness: ObjectivesHarness,
    overlay: Partial<Omit<Overlay, 'id'>> = { parked: true },
  ) {
    await harness.orphans.add({
      userId: adaId,
      nodeId: 'PVT_gone',
      title: 'Old roadmap',
      orphanedAt: fixedNow,
      overlay,
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
  vi.useRealTimers();
});

describe('GET /objectives/orphans', () => {
  it('needs a signed-in person', async () => {
    const harness = await Served.synced();

    const response = await (
      await harness.start()
    ).inject({ url: '/objectives/orphans' });

    expect(response.statusCode).toBe(401);
  });

  it('lists the person’s orphans with what each overlay holds, and nobody else’s', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness, { parked: true, priority: 'P2' });

    expect(await Served.orphaned(harness)).toEqual([
      {
        id: 'PVT_gone',
        kind: 'initiative',
        title: 'Old roadmap',
        url: 'https://github.com/acme/app',
        orphanedAt: fixedNow.toISOString(),
        kept: false,
        overlay: {
          parked: true,
          manualProgress: null,
          priority: 'P2',
          dueDate: null,
        },
      },
    ]);
    expect(await Served.orphaned(harness, graceId)).toEqual([]);
  });
});

describe('POST /objectives/orphans/:nodeId/resolve', () => {
  it('deletes the overlay and the orphan, and clears the Needs you item', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'delete',
    });

    expect(response.statusCode).toBe(200);
    expect(await Served.orphaned(harness)).toEqual([]);
    expect(harness.overlays.stored.size).toBe(0);
    expect(harness.attention.cleared).toEqual([
      { userId: adaId, nodeId: 'PVT_gone' },
    ]);
  });

  it('keeps the overlay and marks the orphan kept, and clears the Needs you item', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'keep',
    });

    expect(response.statusCode).toBe(200);
    expect(await Served.orphaned(harness)).toEqual([
      expect.objectContaining({ id: 'PVT_gone', kept: true }),
    ]);
    expect(harness.overlays.stored.size).toBe(1);
    expect(harness.attention.cleared).toEqual([
      { userId: adaId, nodeId: 'PVT_gone' },
    ]);
  });

  it('answers 404 to another person and leaves the orphan alone', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);

    const response = await Served.resolve(
      harness,
      'PVT_gone',
      { action: 'delete' },
      graceId,
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'ORPHAN_NOT_FOUND' });
    expect(await Served.orphaned(harness)).toHaveLength(1);
    expect(harness.attention.cleared).toEqual([]);
  });

  it('answers 404 for a node that isn’t an orphan', async () => {
    const response = await Served.resolve(await Served.synced(), 'PVT_docs', {
      action: 'keep',
    });

    expect(response.statusCode).toBe(404);
  });

  it.each([
    ['an action it doesn’t know', { action: 'archive' }],
    ['a move with no target', { action: 'reparent' }],
    ['a target on a delete', { action: 'delete', targetNodeId: 'PVT_docs' }],
  ])('rejects %s', async (_label, payload) => {
    const harness = await Served.synced();
    await Served.orphan(harness);

    const response = await Served.resolve(harness, 'PVT_gone', payload);

    expect(response.statusCode).toBe(400);
  });
});

describe('POST /objectives/orphans/:nodeId/resolve reparent', () => {
  it('moves every field to a target whose tracker sets none', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness, {
      parked: true,
      priority: 'P3',
      dueDate: '2027-03-01',
      manualProgress: 20,
    });

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'PVT_docs',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      overlay: {
        id: 'PVT_docs',
        parked: true,
        priority: 'P3',
        dueDate: '2027-03-01',
        manualProgress: 20,
      },
      droppedFields: [],
    });
    expect([...harness.overlays.stored.keys()]).toEqual([`${adaId}/PVT_docs`]);
    expect(await Served.orphaned(harness)).toEqual([]);
    expect(harness.attention.cleared).toEqual([
      { userId: adaId, nodeId: 'PVT_gone' },
    ]);
  });

  it('drops and names the fields the target’s tracker owns', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness, {
      parked: true,
      priority: 'P3',
      dueDate: '2027-03-01',
      manualProgress: 20,
    });

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'PVT_launch',
    });

    expect(response.json()).toEqual({
      overlay: {
        id: 'PVT_launch',
        parked: true,
        priority: 'P3',
        dueDate: null,
        manualProgress: null,
      },
      droppedFields: ['dueDate', 'manualProgress'],
    });
  });
});

describe('POST /objectives/orphans/:nodeId/resolve reparent refusals', () => {
  it('answers 404 for a target outside the person’s initiatives and epics, and keeps the orphan', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'PVT_other',
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
    expect(await Served.orphaned(harness)).toHaveLength(1);
    expect(harness.attention.cleared).toEqual([]);
  });

  it('answers 409 for a target that has an overlay, and changes nothing', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);
    await Served.patch(harness, 'PVT_docs', { parked: true });

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'PVT_docs',
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'TARGET_HAS_OVERLAY' });
    expect(await Served.orphaned(harness)).toHaveLength(1);
    expect(harness.attention.cleared).toEqual([]);
  });
});
