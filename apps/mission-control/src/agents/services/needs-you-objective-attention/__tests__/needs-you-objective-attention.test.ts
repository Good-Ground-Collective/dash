import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { NeedsYouObjectiveAttention } from '#src/agents/services/needs-you-objective-attention/needs-you-objective-attention.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

const ada = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001';
const grace = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0002';

let items: InMemoryNeedsYouItems;
let published: LiveEvent[];
let attention: NeedsYouObjectiveAttention;

beforeEach(() => {
  items = new InMemoryNeedsYouItems();
  const liveEvents = new InProcessLiveEvents();
  published = [];
  liveEvents.subscribe((event) => published.push(event));
  attention = new NeedsYouObjectiveAttention({ items, liveEvents });
});

describe('NeedsYouObjectiveAttention', () => {
  it('opens one item for the owner and publishes needs-you.opened to that person only', async () => {
    await attention.raise({ userId: ada, nodeId: 'node-1', title: 'Ship it' });

    expect(await items.listOpen({ userId: ada })).toMatchObject([
      {
        kind: 'orphaned_objective',
        objective: { nodeId: 'node-1', title: 'Ship it' },
        resolvedAt: null,
      },
    ]);
    expect(await items.listOpen({ userId: grace })).toEqual([]);
    expect(published).toMatchObject([
      {
        type: 'needs-you.opened',
        audience: { kind: 'person', userId: ada },
        data: { kind: 'orphaned_objective', objective: { nodeId: 'node-1' } },
      },
    ]);
  });

  it('opens nothing and publishes nothing when the objective is already raised', async () => {
    await attention.raise({ userId: ada, nodeId: 'node-1', title: null });
    await attention.raise({ userId: ada, nodeId: 'node-1', title: null });

    expect(await items.listOpen({ userId: ada })).toHaveLength(1);
    expect(published).toHaveLength(1);
  });

  it('keeps one item for each person who has the same node orphaned', async () => {
    await attention.raise({ userId: ada, nodeId: 'node-1', title: null });
    await attention.raise({ userId: grace, nodeId: 'node-1', title: null });

    expect(await items.listOpen({ userId: ada })).toHaveLength(1);
    expect(await items.listOpen({ userId: grace })).toHaveLength(1);
  });

  it('resolves the item and publishes needs-you.resolved to the owner when cleared', async () => {
    await attention.raise({ userId: ada, nodeId: 'node-1', title: 'Ship it' });
    published.length = 0;

    await attention.clear({ userId: ada, nodeId: 'node-1' });

    expect(await items.listOpen({ userId: ada })).toEqual([]);
    expect(published).toMatchObject([
      {
        type: 'needs-you.resolved',
        audience: { kind: 'person', userId: ada },
        data: { kind: 'orphaned_objective', resolvedAt: expect.any(String) },
      },
    ]);
  });

  it('publishes nothing when clearing an objective that was never raised', async () => {
    await attention.clear({ userId: ada, nodeId: 'node-1' });

    expect(published).toEqual([]);
  });

  it('opens a new item when an objective is orphaned again after it resolved', async () => {
    await attention.raise({ userId: ada, nodeId: 'node-1', title: null });
    await attention.clear({ userId: ada, nodeId: 'node-1' });
    await attention.raise({ userId: ada, nodeId: 'node-1', title: null });

    expect(await items.listOpen({ userId: ada })).toHaveLength(1);
  });
});
