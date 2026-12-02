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
import { VerdictsDatabase } from '#src/mentions/repositories/mention-verdicts/__tests__/support/verdicts-database.ts';

const databaseUrl = inject('databaseUrl');
let opened: VerdictsDatabase | undefined;

const tokens = { input: 900, cachedInput: 0, output: 0, reasoning: 0 };

beforeAll(async () => {
  if (databaseUrl !== null) {
    opened = await VerdictsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_spend',
    });
  }
});

beforeEach(async () => {
  await opened?.reset();
});

afterAll(async () => {
  await opened?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleMentionSpendRepository', () => {
  it('adds up what was spent since a moment, failed calls included', async () => {
    const { spend, mention } = VerdictsDatabase.required(opened);
    const held = await mention();
    const record = async (props: {
      status: 'classified' | 'failed';
      costMicroUsd: number;
      spentAt: string;
    }) =>
      spend.record({
        userId: mentionPeople.ada,
        mentionId: held.id,
        status: props.status,
        model: 'gpt-6-luna',
        tokens,
        costMicroUsd: props.costMicroUsd,
        spentAt: new Date(props.spentAt),
      });
    await record({
      status: 'classified',
      costMicroUsd: 90,
      spentAt: '2026-12-02T10:00:00.000Z',
    });
    await record({
      status: 'failed',
      costMicroUsd: 10,
      spentAt: '2026-12-03T10:00:00.000Z',
    });
    await record({
      status: 'classified',
      costMicroUsd: 500,
      spentAt: '2026-11-20T10:00:00.000Z',
    });

    expect(
      await spend.spentSince({ since: new Date('2026-12-01T00:00:00.000Z') }),
    ).toBe(100);
  });

  it('meters a call once however often it is recorded for the same mention and moment', async () => {
    const { spend, mention } = VerdictsDatabase.required(opened);
    const held = await mention();
    const call = {
      userId: mentionPeople.ada,
      mentionId: held.id,
      status: 'failed' as const,
      model: null,
      tokens,
      costMicroUsd: 40,
      spentAt: new Date('2026-12-02T10:00:00.000Z'),
    };

    await spend.record(call);
    await spend.record(call);
    await spend.record({
      ...call,
      spentAt: new Date('2026-12-02T10:10:00.000Z'),
    });

    expect(
      await spend.spentSince({ since: new Date('2026-12-01T00:00:00.000Z') }),
    ).toBe(80);
  });
});
