import { describe, expect, it } from 'vitest';

import {
  fixedNow,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';

Served.install();

describe('GET /objectives connections', () => {
  it('says how the last read of each connection went', async () => {
    const objectives = await Served.objectives(await Served.synced());

    expect(objectives.connections).toEqual([
      {
        id: expect.any(String),
        provider: 'github',
        accountLogin: 'acme',
        site: null,
        lastSyncedAt: fixedNow.toISOString(),
        lastAttemptedAt: fixedNow.toISOString(),
        lastError: null,
        truncated: false,
        droppedKeys: [],
      },
    ]);
  });
});

describe('GET /objectives/orphans', () => {
  it('needs a signed-in person', async () => {
    const harness = await Served.synced();

    const response = await (
      await harness.start()
    ).inject({ url: '/objectives/orphans' });

    expect(response.statusCode).toBe(401);
  });

  it('lists the workspace’s orphans with what each overlay holds, and none of them to another workspace’s member', async () => {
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
  it('deletes the overlay and the orphan', async () => {
    const harness = await Served.synced();
    await Served.orphan(harness);

    const response = await Served.resolve(harness, 'PVT_gone', {
      action: 'delete',
    });

    expect(response.statusCode).toBe(200);
    expect(await Served.orphaned(harness)).toEqual([]);
    expect(harness.overlays.stored.size).toBe(0);
  });

  it('keeps the overlay and marks the orphan kept', async () => {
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
