import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { NeedsYouMentionAttention } from '#src/agents/services/needs-you-mention-attention/needs-you-mention-attention.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ada = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001';
const grace = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0002';

const mention = {
  provider: 'github',
  externalId: 'IC_default',
  author: 'grace-example',
  text: '> an earlier message\n\nCould @ada-example take a look at this?',
  url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
  subject: 'acme-widgets/storefront#3 Fix the cart',
};

const asAda = { workspaceId: foundingWorkspaceId, userId: ada };

let items: InMemoryNeedsYouItems;
let published: LiveEvent[];
let attention: NeedsYouMentionAttention;

beforeEach(() => {
  items = new InMemoryNeedsYouItems();
  const liveEvents = new InProcessLiveEvents();
  published = [];
  liveEvents.subscribe((event) => published.push(event));
  attention = new NeedsYouMentionAttention({
    items: items.mentions,
    liveEvents,
  });
});

describe('NeedsYouMentionAttention', () => {
  it('opens one item for the person, with the excerpt and its urgency, and tells only that person', async () => {
    await attention.raise({
      ...asAda,
      mention,
      urgency: 4,
    });

    expect(await items.listOpen(asAda)).toMatchObject([
      {
        kind: 'mention',
        mention: {
          author: 'grace-example',
          excerpt: 'Could @ada-example take a look at this?',
          url: mention.url,
          urgency: 4,
        },
      },
    ]);
    expect(await items.listOpen({ ...asAda, userId: grace })).toEqual([]);
    expect(published).toMatchObject([
      {
        type: 'needs-you.opened',
        audience: { kind: 'person', userId: ada },
        data: { kind: 'mention', mention: { urgency: 4 } },
      },
    ]);
  });

  it('keeps one item for a mention raised twice, and says so again only when it changed', async () => {
    await attention.raise({
      ...asAda,
      mention,
      urgency: 3,
    });
    await attention.raise({
      ...asAda,
      mention,
      urgency: 3,
    });
    await attention.raise({
      ...asAda,
      mention,
      urgency: 5,
    });

    expect(await items.listOpen(asAda)).toMatchObject([
      { mention: { urgency: 5 } },
    ]);
    expect(published).toHaveLength(2);
  });
});

describe('NeedsYouMentionAttention closing a mention', () => {
  it('resolves the item and tells the person', async () => {
    await attention.raise({
      ...asAda,
      mention,
      urgency: 3,
    });
    published.length = 0;

    await attention.close({
      ...asAda,
      provider: 'github',
      externalId: 'IC_default',
    });

    expect(await items.listOpen(asAda)).toEqual([]);
    expect(published).toMatchObject([
      {
        type: 'needs-you.resolved',
        audience: { kind: 'person', userId: ada },
        data: { kind: 'mention', resolvedAt: expect.any(String) },
      },
    ]);
  });

  it('says nothing when closing a mention that was never raised', async () => {
    await attention.close({
      ...asAda,
      provider: 'github',
      externalId: 'IC_default',
    });

    expect(published).toEqual([]);
  });
});

describe('NeedsYouMentionAttention for a mention read in two workspaces', () => {
  const elsewhere = 'e0000000-0000-4000-8000-0000000000ee';

  it('holds one item in each, and closing one leaves the other open', async () => {
    for (const workspaceId of [foundingWorkspaceId, elsewhere]) {
      await attention.raise({ workspaceId, userId: ada, mention, urgency: 3 });
    }

    await attention.close({
      workspaceId: elsewhere,
      userId: ada,
      provider: 'github',
      externalId: 'IC_default',
    });

    await expect(items.listOpen(asAda)).resolves.toHaveLength(1);
    await expect(
      items.listOpen({ workspaceId: elsewhere, userId: ada }),
    ).resolves.toEqual([]);
  });
});
