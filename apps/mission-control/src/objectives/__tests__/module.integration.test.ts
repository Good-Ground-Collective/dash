import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';

Served.install();

describe('POST /objectives/orphans/:nodeId/resolve when the orphan is gone', () => {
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
    expect(harness.attention.cleared).toEqual([
      { userId: graceId, nodeId: 'PVT_gone' },
    ]);
  });

  it.each([
    ['delete', { action: 'delete' }],
    ['keep', { action: 'keep' }],
    ['reparent', { action: 'reparent', targetNodeId: 'PVT_docs' }],
  ])(
    'answers 404 and clears the item when the orphan vanishes before the %s lands',
    async (_label, payload) => {
      const harness = await Served.synced();
      await Served.orphan(harness);
      const list = harness.orphans.listFor.bind(harness.orphans);
      harness.orphans.listFor = async (props) => {
        const listed = await list(props);
        harness.orphans.vanish({ userId: adaId, nodeId: 'PVT_gone' });
        return listed;
      };

      const response = await Served.resolve(harness, 'PVT_gone', payload);

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'ORPHAN_NOT_FOUND' });
      expect(harness.overlays.stored.has(`${adaId}/PVT_docs`)).toBe(false);
      expect(harness.attention.cleared).toEqual([
        { userId: adaId, nodeId: 'PVT_gone' },
      ]);
    },
  );

  it('clears the item on a retry after clearing failed once following a delete', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);
    harness.attention.failNextClear = new Error('needs you is down');

    const first = await Served.resolve(harness, 'PVT_gone', {
      action: 'delete',
    });
    const retry = await Served.resolve(harness, 'PVT_gone', {
      action: 'delete',
    });

    expect(first.statusCode).toBe(500);
    expect(retry.statusCode).toBe(404);
    expect(harness.attention.cleared).toEqual([
      { userId: adaId, nodeId: 'PVT_gone' },
    ]);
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

describe('POST /objectives/orphans/:nodeId/resolve reparent onto an owned field', () => {
  it('drops the priority a target’s tracker owns and holds none on the moved overlay', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness, { parked: false, priority: 'P3' });

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'reparent',
      targetNodeId: 'E1',
    });

    expect(response.json()).toMatchObject({
      droppedFields: ['priority'],
      overlay: { id: 'E1', priority: null },
    });
    expect(harness.overlays.stored.get(`${adaId}/E1`)?.priority).toBe(null);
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
