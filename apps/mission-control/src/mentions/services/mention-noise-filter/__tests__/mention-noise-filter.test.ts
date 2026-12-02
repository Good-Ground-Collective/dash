import { describe, expect, it } from 'vitest';

import {
  ada,
  now,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';

describe('RuledMentionNoiseFilter', () => {
  it('keeps what survives every rule and names the rule that dropped each of the rest', () => {
    const question = SyntheticMentions.github({ externalId: 'IC_question' });
    const bot = SyntheticMentions.github({
      externalId: 'IC_bot',
      author: {
        handle: 'dependabot[bot]',
        name: 'dependabot[bot]',
        accountType: 'Bot',
      },
    });
    const old = SyntheticMentions.github({
      externalId: 'IC_old',
      createdAt: '2026-11-01T00:00:00.000Z',
    });

    const result = new RuledMentionNoiseFilter().apply({
      mentions: [bot, question, old],
      recipient: { handle: ada.login },
      now,
    });

    expect(result.kept).toEqual([question]);
    expect(
      result.dropped.map(({ mention, ruleId }) => [mention.externalId, ruleId]),
    ).toEqual([
      ['IC_bot', 'bot-author'],
      ['IC_old', 'older-than-seven-days'],
    ]);
  });

  it('judges a mention for the person it is being read for', () => {
    const mention = SyntheticMentions.github();

    const forSomeoneElse = new RuledMentionNoiseFilter().apply({
      mentions: [mention],
      recipient: { handle: 'someone-else' },
      now,
    });

    expect(forSomeoneElse.kept).toEqual([]);
  });

  it('takes the rules it is given', () => {
    const filter = new RuledMentionNoiseFilter({
      rules: [
        { id: 'everything', description: 'Drops it all.', drops: () => true },
      ],
    });

    expect(
      filter.apply({
        mentions: [SyntheticMentions.github()],
        recipient: { handle: ada.login },
        now,
      }).dropped,
    ).toMatchObject([{ ruleId: 'everything' }]);
  });
});
