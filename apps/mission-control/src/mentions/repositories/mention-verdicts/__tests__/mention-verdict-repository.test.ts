import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { DecidingMentionClassification } from '#src/mentions/services/mention-classification/mention-classification.ts';
import { mentionPeople } from '#src/mentions/__tests__/support/mentions-database.ts';
import {
  classified,
  decidedAt,
  failed,
  VerdictsDatabase,
} from '#src/mentions/repositories/mention-verdicts/__tests__/support/verdicts-database.ts';

const databaseUrl = inject('databaseUrl');
let opened: VerdictsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    opened = await VerdictsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_verdicts',
    });
  }
});

beforeEach(async () => {
  await opened?.reset();
});

afterAll(async () => {
  await opened?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionVerdictRepository keeping verdicts',
  () => {
    it('stores a verdict with its probabilities, urgency, model and time, and gives it back', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const held = await mention();

      const verdict = await verdicts.settle({
        mentionId: held.id,
        verdict: classified,
      });

      expect(verdict).toEqual({
        mentionId: held.id,
        outcome: 'classified',
        fallbackReason: null,
        actionableProbability: 0.4,
        urgencyScore: 1.2,
        urgency: 2,
        urgencyProbabilities: [0.1, 0.6, 0.2, 0.05, 0.05],
        model: 'gpt-6-luna',
        attempts: 0,
        decidedAt,
        override: null,
        overriddenAt: null,
      });
      expect(await verdicts.find({ mentionId: held.id })).toEqual(verdict);
    });

    it('stores a verdict without urgency probabilities as none', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const held = await mention();

      const verdict = await verdicts.settle({
        mentionId: held.id,
        verdict: { ...classified, urgencyProbabilities: null },
      });

      expect(verdict.urgencyProbabilities).toBeNull();
      expect(
        (await verdicts.find({ mentionId: held.id }))?.urgencyProbabilities,
      ).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionVerdictRepository keeping the override',
  () => {
    it('keeps the person’s override when the mention is judged again', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const held = await mention();
      await verdicts.settle({ mentionId: held.id, verdict: classified });
      await verdicts.override({
        userId: mentionPeople.ada,
        mentionId: held.id,
        override: 'show',
        at: decidedAt,
      });

      const again = await verdicts.settle({
        mentionId: held.id,
        verdict: { ...classified, actionableProbability: 0.1 },
      });

      expect(again).toMatchObject({
        actionableProbability: 0.1,
        override: 'show',
        overriddenAt: decidedAt,
      });
    });

    it('goes with its mention', async () => {
      const { verdicts, store, mention } = VerdictsDatabase.required(opened);
      const held = await mention();
      await verdicts.settle({ mentionId: held.id, verdict: classified });

      await store.mentions.forget({
        userId: mentionPeople.ada,
        provider: 'jira',
        externalIds: [held.externalId],
      });

      expect(await verdicts.find({ mentionId: held.id })).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionVerdictRepository counting attempts',
  () => {
    it('counts failed calls as attempts, and a judgment clears them', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const later = new Date(decidedAt.getTime() + 10 * 60_000);
      const held = await mention();

      await verdicts.settle({ mentionId: held.id, verdict: failed });
      const second = await verdicts.settle({
        mentionId: held.id,
        verdict: { ...failed, decidedAt: later },
      });
      const budgetReached = await verdicts.settle({
        mentionId: held.id,
        verdict: {
          outcome: 'unclassified',
          fallbackReason: 'budget_reached',
          decidedAt: later,
        },
      });
      const judged = await verdicts.settle({
        mentionId: held.id,
        verdict: classified,
      });

      expect(second).toMatchObject({ attempts: 2, fallbackReason: 'failed' });
      expect(budgetReached.attempts).toBe(2);
      expect(judged).toMatchObject({ attempts: 0, fallbackReason: null });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionVerdictRepository settling the same judgment twice',
  () => {
    it('counts one attempt and meters one call, as a replayed durable step settles it twice', async () => {
      const { verdicts, spend, store, mention } =
        VerdictsDatabase.required(opened);
      const held = await mention();
      const classification = new DecidingMentionClassification({
        mentions: store.mentions,
        verdicts,
        spend,
        attention: { raise: async () => {}, close: async () => {} },
        classifier: null,
        budget: null,
      });
      const settle = async () =>
        classification.settle({
          mentionId: held.id,
          now: decidedAt,
          judged: {
            text: held.text,
            judgment: {
              status: 'failed',
              failure: {
                reason: 'provider',
                model: null,
                tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
                costMicroUsd: 25,
              },
            },
          },
        });

      await settle();
      await settle();

      expect(await verdicts.find({ mentionId: held.id })).toMatchObject({
        fallbackReason: 'failed',
        attempts: 1,
      });
      expect(
        await spend.spentSince({ since: new Date('2026-12-01T00:00:00.000Z') }),
      ).toBe(25);
      const rows = await store.database.orm.execute(
        'select count(*)::int as count from mention_spend',
      );
      expect(rows.rows[0]).toEqual({ count: 1 });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionVerdictRepository overriding',
  () => {
    it('records the override on the person’s own judged mention and clears it with null', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const held = await mention();
      await verdicts.settle({ mentionId: held.id, verdict: classified });

      const hidden = await verdicts.override({
        userId: mentionPeople.ada,
        mentionId: held.id,
        override: 'hide',
        at: decidedAt,
      });
      const cleared = await verdicts.override({
        userId: mentionPeople.ada,
        mentionId: held.id,
        override: null,
        at: decidedAt,
      });

      expect(hidden?.verdict).toMatchObject({
        override: 'hide',
        overriddenAt: decidedAt,
      });
      expect(hidden?.mention.id).toBe(held.id);
      expect(cleared?.verdict).toMatchObject({
        override: null,
        overriddenAt: null,
      });
    });

    it('answers null for another person’s mention and for one with no verdict', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const held = await mention();
      const decide = async (userId: string) =>
        verdicts.override({
          userId,
          mentionId: held.id,
          override: 'show',
          at: decidedAt,
        });

      expect(await decide(mentionPeople.ada)).toBeNull();

      await verdicts.settle({ mentionId: held.id, verdict: classified });
      expect(await decide(mentionPeople.grace)).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionVerdictRepository listing',
  () => {
    it('lists the person’s judged mentions newest first, and no one else’s', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const older = await mention();
      const newer = await mention({
        externalId: 'example.atlassian.net/comment/2',
        createdAt: '2026-12-01T12:00:00.000Z',
      });
      await verdicts.settle({ mentionId: older.id, verdict: classified });
      await verdicts.settle({ mentionId: newer.id, verdict: failed });

      const listed = await verdicts.recent({
        userId: mentionPeople.ada,
        limit: 10,
      });

      expect(listed.map(({ mention: held }) => held.externalId)).toEqual([
        'example.atlassian.net/comment/2',
        'example.atlassian.net/comment/1',
      ]);
      expect(
        await verdicts.recent({ userId: mentionPeople.grace, limit: 10 }),
      ).toEqual([]);
    });

    it('lists the person’s mentions judged since a moment, the latest judgment first', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const earlier = await mention();
      const later = await mention({
        externalId: 'example.atlassian.net/comment/2',
      });
      const stale = await mention({
        externalId: 'example.atlassian.net/comment/3',
      });
      await verdicts.settle({ mentionId: earlier.id, verdict: classified });
      await verdicts.settle({
        mentionId: later.id,
        verdict: { ...failed, decidedAt: new Date('2026-12-03T10:00:00.000Z') },
      });
      await verdicts.settle({
        mentionId: stale.id,
        verdict: { ...failed, decidedAt: new Date('2026-11-20T10:00:00.000Z') },
      });

      const listed = await verdicts.decidedSince({
        userId: mentionPeople.ada,
        since: new Date('2026-12-01T00:00:00.000Z'),
        limit: 10,
      });

      expect(listed.map(({ mention: held }) => held.externalId)).toEqual([
        'example.atlassian.net/comment/2',
        'example.atlassian.net/comment/1',
      ]);
      expect(
        await verdicts.decidedSince({
          userId: mentionPeople.grace,
          since: new Date('2026-12-01T00:00:00.000Z'),
          limit: 10,
        }),
      ).toEqual([]);
    });
  },
);
