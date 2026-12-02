import { describe, expect, it } from 'vitest';

import { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import {
  ada,
  now,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { StoringMentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';

const connectionId = '00000000-0000-4000-8000-0000000000c1';
const recipient = { userId: ada.userId, connectionId, handle: ada.login };

class Collecting {
  readonly mentions = new InMemoryMentions();
  readonly collection = new StoringMentionCollection({
    filter: new RuledMentionNoiseFilter(),
    mentions: this.mentions,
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
