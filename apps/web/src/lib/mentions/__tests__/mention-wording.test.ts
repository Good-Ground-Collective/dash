import { describe, expect, it } from 'vitest';
import type {
  FilteredMention,
  MentionClassificationReport,
} from '#lib/api/mentions/mention-contracts.ts';
import { MentionWording } from '#lib/mentions/mention-wording.ts';

const judged: FilteredMention = {
  id: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001',
  provider: 'github',
  author: 'Grace Example',
  excerpt: 'Thanks for the fix!',
  url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
  subject: 'acme-widgets/storefront#3 Fix the cart',
  mentionedAt: new Date('2026-12-01T11:00:00.000Z'),
  shown: false,
  override: null,
  verdict: {
    outcome: 'classified',
    fallbackReason: null,
    actionableProbability: 0.124,
    urgency: 1,
    model: 'gpt-6-luna',
    decidedAt: new Date('2026-12-01T11:05:00.000Z'),
  },
};

const report: MentionClassificationReport = {
  configured: true,
  budget: { month: '2026-11', spentUsd: 0.42, capUsd: 5, reached: false },
  stoppedBecause: null,
};

describe('MentionWording spend', () => {
  it('shows cents spent against a whole-dollar cap', () => {
    expect(MentionWording.spendReadout(report.budget)).toBe(
      'Mentions: $0.42 of $5 this month',
    );
  });

  it('does not round a fraction of a cent down to nothing', () => {
    expect(
      MentionWording.spendReadout({ ...report.budget, spentUsd: 0.004 }),
    ).toBe('Mentions: under $0.01 of $5 this month');
  });

  it('says nothing while mentions are judged', () => {
    expect(MentionWording.stoppedNotice(report)).toBeNull();
  });

  it('says mentions are shown unchecked until next month when the budget is used up', () => {
    expect(
      MentionWording.stoppedNotice({
        ...report,
        stoppedBecause: 'monthly_budget_used',
      }),
    ).toBe(
      'The $5 mentions budget for the month is used up. Mentions that name you are shown without being checked until December.',
    );
  });

  it('says every mention is shown when there is no OpenAI key', () => {
    expect(
      MentionWording.stoppedNotice({
        ...report,
        stoppedBecause: 'not_configured',
      }),
    ).toContain('no key, so every mention that names you is shown');
  });
});

describe('MentionWording verdicts', () => {
  it('words a judged verdict with its probability, urgency and model', () => {
    expect(MentionWording.verdict(judged)).toMatch(
      /^12% likely to need you · urgency 1 of 5 · gpt-6-luna · Dec 1, /u,
    );
  });

  it('says why a mention was shown without being judged', () => {
    const unjudged: FilteredMention = {
      ...judged,
      shown: true,
      verdict: {
        ...judged.verdict,
        outcome: 'unclassified',
        fallbackReason: 'budget_reached',
        actionableProbability: null,
        urgency: null,
        model: null,
      },
    };

    expect(MentionWording.verdict(unjudged)).toBe(
      'Shown without being judged: the monthly budget was used up.',
    );
  });

  it('offers Show anyway on a hidden mention and Hide on a shown one', () => {
    expect(MentionWording.action(judged)).toEqual({
      label: 'Show anyway',
      decision: 'show',
    });
    expect(MentionWording.action({ ...judged, shown: true })).toEqual({
      label: 'Hide',
      decision: 'hide',
    });
  });

  it('says whose call it is', () => {
    expect(MentionWording.status(judged)).toBe('Hidden');
    expect(MentionWording.status({ ...judged, shown: true })).toBe('Shown');
    expect(
      MentionWording.status({ ...judged, shown: true, override: 'show' }),
    ).toBe('Shown by you');
    expect(MentionWording.status({ ...judged, override: 'hide' })).toBe(
      'Hidden by you',
    );
  });
});

describe('MentionWording link', () => {
  it('words the link to a GitHub mention and to a Jira one the same wherever it shows', () => {
    expect(MentionWording.link('github')).toBe('Open on GitHub');
    expect(MentionWording.link('jira')).toBe('Open in Jira');
  });
});
