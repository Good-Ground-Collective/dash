import { describe, expect, it } from 'vitest';

import { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import { RecordingMentionAttention } from '#src/mentions/__tests__/support/classification/recording-mention-attention.ts';
import {
  ada,
  now,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { StoringMentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';

const connectionId = '00000000-0000-4000-8000-0000000000c1';
const recipient = {
  userId: ada.userId,
  workspaceId: foundingWorkspaceId,
  connectionId,
  handle: ada.login,
};

class Collecting {
  readonly mentions = new InMemoryMentions();
  readonly attention = new RecordingMentionAttention();
  readonly collection = new StoringMentionCollection({
    filter: new RuledMentionNoiseFilter(),
    mentions: this.mentions,
    attention: this.attention,
  });
}

describe('StoringMentionCollection', () => {
  it('keeps a mention that survives the rules with its text, author, link and time', async () => {
    const collecting = new Collecting();

    const collected = await collecting.collection.collect({
      recipient,
      mentions: [SyntheticMentions.github()],
      now,
    });

    expect(collected.stored).toBe(1);
    expect(collecting.mentions.kept).toMatchObject([
      {
        userId: ada.userId,
        connectionId,
        url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
        text: 'Could @ada-example take a look at this?',
        author: { handle: 'grace-example' },
        mentionedAt: new Date('2026-12-01T11:00:00.000Z'),
      },
    ]);
  });

  it('keeps nothing the rules drop', async () => {
    const collecting = new Collecting();

    const collected = await collecting.collection.collect({
      recipient,
      mentions: [
        SyntheticMentions.github({
          author: {
            handle: 'ada-example',
            name: 'ada-example',
            accountType: 'User',
          },
        }),
      ],
      now,
    });

    expect(collected.stored).toBe(0);
    expect(collected.dropped).toMatchObject([{ ruleId: 'own-text' }]);
    expect(collecting.mentions.kept).toEqual([]);
  });

  it('keeps a mention once however often it is read', async () => {
    const collecting = new Collecting();
    const mention = SyntheticMentions.github();

    const first = await collecting.collection.collect({
      recipient,
      mentions: [mention],
      now,
    });
    const second = await collecting.collection.collect({
      recipient,
      mentions: [mention],
      now,
    });

    expect([first.stored, second.stored]).toEqual([1, 0]);
    expect(collecting.mentions.kept).toHaveLength(1);
  });
});

describe('StoringMentionCollection forgetting', () => {
  it('forgets a stored mention when a later version no longer names the person', async () => {
    const collecting = new Collecting();
    await collecting.collection.collect({
      recipient,
      mentions: [SyntheticMentions.github()],
      now,
    });

    const collected = await collecting.collection.collect({
      recipient,
      mentions: [
        SyntheticMentions.github({
          text: 'Could someone take a look at this?',
          mentions: [],
        }),
      ],
      now,
    });

    expect(collected.forgotten).toEqual([
      { provider: 'github', externalId: 'IC_default' },
    ]);
    expect(collecting.mentions.kept).toEqual([]);
  });

  it('forgets a stored mention when a later version only quotes the person', async () => {
    const collecting = new Collecting();
    await collecting.collection.collect({
      recipient,
      mentions: [SyntheticMentions.github()],
      now,
    });

    const collected = await collecting.collection.collect({
      recipient,
      mentions: [
        SyntheticMentions.github({
          text: '> Could @ada-example take a look at this?',
          mentions: [{ handle: ada.login, quoted: true }],
        }),
      ],
      now,
    });

    expect(collected.dropped).toMatchObject([{ ruleId: 'quoted-only' }]);
    expect(collected.forgotten).toHaveLength(1);
    expect(collecting.mentions.kept).toEqual([]);
  });
});

describe('StoringMentionCollection taking a forgotten mention back from Needs you', () => {
  it('closes the item raised from a mention when a later version no longer names the person', async () => {
    const collecting = new Collecting();
    await collecting.collection.collect({
      recipient,
      mentions: [SyntheticMentions.github()],
      now,
    });
    await collecting.attention.raise({
      userId: ada.userId,
      mention: {
        provider: 'github',
        externalId: 'IC_default',
        author: 'grace-example',
        text: 'Could @ada-example take a look at this?',
        url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
        subject: 'acme-widgets/storefront#3 Fix the cart',
      },
      urgency: 3,
    });

    await collecting.collection.collect({
      recipient,
      mentions: [
        SyntheticMentions.github({
          text: 'Could someone take a look at this?',
          mentions: [],
        }),
      ],
      now,
    });

    expect(collecting.attention.open).toEqual([]);
    expect(collecting.attention.closed).toEqual([
      {
        userId: ada.userId,
        workspaceId: recipient.workspaceId,
        provider: 'github',
        externalId: 'IC_default',
      },
    ]);
  });

  it('closes nothing while the mention still names the person', async () => {
    const collecting = new Collecting();

    await collecting.collection.collect({
      recipient,
      mentions: [SyntheticMentions.github()],
      now,
    });

    expect(collecting.attention.closed).toEqual([]);
  });
});

describe('StoringMentionCollection retracting only for a lost mention', () => {
  it('keeps a stored mention when a later version is dropped for another rule', async () => {
    const collecting = new Collecting();
    await collecting.collection.collect({
      recipient,
      mentions: [SyntheticMentions.github()],
      now,
    });

    const collected = await collecting.collection.collect({
      recipient,
      mentions: [
        SyntheticMentions.github({
          author: {
            handle: 'build-helper[bot]',
            name: 'build-helper[bot]',
            accountType: 'Bot',
          },
        }),
      ],
      now,
    });

    expect(collected.dropped).toMatchObject([{ ruleId: 'bot-author' }]);
    expect(collected.forgotten).toEqual([]);
    expect(collecting.mentions.kept).toHaveLength(1);
  });
});
