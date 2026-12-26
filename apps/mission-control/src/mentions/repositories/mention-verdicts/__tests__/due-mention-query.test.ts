import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  classified,
  decidedAt,
  failed,
  VerdictsDatabase,
} from '#src/mentions/repositories/mention-verdicts/__tests__/support/verdicts-database.ts';

const databaseUrl = inject('databaseUrl');
let opened: VerdictsDatabase | undefined;

class Due {
  static async ids(props: { retryUnjudged: boolean; minutesAfter?: number }) {
    return VerdictsDatabase.required(opened).verdicts.pending({
      limit: 10,
      maxFailedAttempts: 3,
      retryUnjudged: props.retryUnjudged,
      now: new Date(decidedAt.getTime() + (props.minutesAfter ?? 0) * 60_000),
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    opened = await VerdictsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_verdict_pending',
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
  'DueMentionQuery what is left to judge',
  () => {
    it('lists a mention never judged, and not one judged and marked classified', async () => {
      const { verdicts, store, mention } = VerdictsDatabase.required(opened);
      const held = await mention();

      expect(await Due.ids({ retryUnjudged: true })).toEqual([held.id]);

      await verdicts.settle({ mentionId: held.id, verdict: classified });
      await store.mentions.markClassified({
        id: held.id,
        text: held.text,
        at: decidedAt,
      });
      expect(await Due.ids({ retryUnjudged: true })).toEqual([]);
    });

    it('lists a judged mention again once an edit clears its mark', async () => {
      const { verdicts, store, mention } = VerdictsDatabase.required(opened);
      const held = await mention();
      await verdicts.settle({ mentionId: held.id, verdict: classified });
      await store.mentions.markClassified({
        id: held.id,
        text: held.text,
        at: decidedAt,
      });

      await mention({ text: '@Ada Example, a new question?' });

      expect(await Due.ids({ retryUnjudged: false })).toEqual([held.id]);
    });

    it('does not mark a mention that was edited while it was being judged', async () => {
      const { store, mention } = VerdictsDatabase.required(opened);
      const held = await mention();
      await mention({ text: '@Ada Example, edited meanwhile' });

      await store.mentions.markClassified({
        id: held.id,
        text: held.text,
        at: decidedAt,
      });

      expect(await Due.ids({ retryUnjudged: true })).toEqual([held.id]);
    });

    it('leaves out a mention of someone who is not in its workspace', async () => {
      const { store, mention } = VerdictsDatabase.required(opened);
      const held = await mention();

      await store.leave(held.userId);

      expect(await Due.ids({ retryUnjudged: true })).not.toContain(held.id);
    });

    it('takes the ones never judged before the ones tried longest ago', async () => {
      const { verdicts, mention } = VerdictsDatabase.required(opened);
      const first = await mention();
      const second = await mention({
        externalId: 'example.atlassian.net/comment/2',
      });
      await verdicts.settle({ mentionId: first.id, verdict: failed });

      expect(await Due.ids({ retryUnjudged: true, minutesAfter: 60 })).toEqual([
        second.id,
        first.id,
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)('DueMentionQuery trying again', () => {
  it('waits twice as long after each failure and gives up after the allowed attempts', async () => {
    const { verdicts, mention } = VerdictsDatabase.required(opened);
    const held = await mention();
    const failAt = async (minutesAfter: number) =>
      verdicts.settle({
        mentionId: held.id,
        verdict: {
          ...failed,
          decidedAt: new Date(decidedAt.getTime() + minutesAfter * 60_000),
        },
      });

    await failAt(0);
    expect(await Due.ids({ retryUnjudged: true, minutesAfter: 9 })).toEqual([]);
    expect(await Due.ids({ retryUnjudged: true, minutesAfter: 10 })).toEqual([
      held.id,
    ]);

    await failAt(10);
    expect(await Due.ids({ retryUnjudged: true, minutesAfter: 29 })).toEqual(
      [],
    );
    expect(await Due.ids({ retryUnjudged: true, minutesAfter: 30 })).toEqual([
      held.id,
    ]);

    await failAt(30);
    expect(await Due.ids({ retryUnjudged: true, minutesAfter: 600 })).toEqual(
      [],
    );
  });

  it('waits 30 minutes before judging again a mention shown unjudged, and only while judging is on', async () => {
    const { verdicts, mention } = VerdictsDatabase.required(opened);
    const held = await mention();
    await verdicts.settle({
      mentionId: held.id,
      verdict: {
        outcome: 'unclassified',
        fallbackReason: 'budget_reached',
        decidedAt,
      },
    });

    expect(await Due.ids({ retryUnjudged: true, minutesAfter: 29 })).toEqual(
      [],
    );
    expect(await Due.ids({ retryUnjudged: true, minutesAfter: 30 })).toEqual([
      held.id,
    ]);
    expect(await Due.ids({ retryUnjudged: false, minutesAfter: 600 })).toEqual(
      [],
    );
  });
});
