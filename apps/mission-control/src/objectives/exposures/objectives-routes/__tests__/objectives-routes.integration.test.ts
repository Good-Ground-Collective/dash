import { describe, expect, it } from 'vitest';

import {
  adaId,
  fixedNow,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';

Served.install();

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
