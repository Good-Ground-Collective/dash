import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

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
        model: 'gpt-6-luna',
        attempts: 0,
        decidedAt,
        override: null,
        overriddenAt: null,
      });
      expect(await verdicts.find({ mentionId: held.id })).toEqual(verdict);
    });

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
      const held = await mention();

      await verdicts.settle({ mentionId: held.id, verdict: failed });
      const second = await verdicts.settle({
        mentionId: held.id,
        verdict: failed,
      });
      const budgetReached = await verdicts.settle({
        mentionId: held.id,
        verdict: {
          outcome: 'unclassified',
          fallbackReason: 'budget_reached',
          decidedAt,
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
  },
);
