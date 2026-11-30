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
  AgentRecordsDatabase,
  reporterIds,
} from '#src/agents/__tests__/support/agent-records-database.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentRecordsDatabase | undefined;
const sample = AgentRecordsDatabase.usageSample;
const firstStart = 1_764_500_000_000_000_000n;
const secondStart = 1_764_500_010_000_000_000n;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_session_usage_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionUsageRepository record',
  () => {
    it('adds up intervals that start at different times and replaces a reading of the same interval only with a later one', async () => {
      const { usage } = AgentRecordsDatabase.required(store);
      await usage.record({
        reportedBy: reporterIds.bench,
        samples: [
          sample({ value: 100 }),
          sample({
            startTimeUnixNano: secondStart,
            timeUnixNano: secondStart + 10_000_000_000n,
            value: 50,
          }),
        ],
      });

      const stale = await usage.record({
        reportedBy: reporterIds.bench,
        samples: [
          sample({ value: 7, timeUnixNano: firstStart + 5_000_000_000n }),
        ],
      });
      const later = await usage.record({
        reportedBy: reporterIds.bench,
        samples: [
          sample({ value: 120, timeUnixNano: firstStart + 20_000_000_000n }),
        ],
      });

      expect(stale).toEqual([]);
      expect(later).toMatchObject([
        { sessionId: 'session-a', usage: { inputTokens: 170 } },
      ]);
    });

    it('keeps usage for a session no heartbeat has described', async () => {
      const { usage, sessions } = AgentRecordsDatabase.required(store);

      await usage.record({
        reportedBy: reporterIds.bench,
        samples: [sample({ sessionId: 'not-yet-seen' })],
      });

      expect(await sessions.listUpdatedSince({ since: new Date(0) })).toEqual(
        [],
      );
      expect(
        await usage.totalsFor({
          sessions: [
            { reportedBy: reporterIds.bench, sessionId: 'not-yet-seen' },
          ],
        }),
      ).toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionUsageRepository totalsFor',
  () => {
    it('totals each measure and model, and keeps principals apart', async () => {
      const { usage } = AgentRecordsDatabase.required(store);
      await usage.record({
        reportedBy: reporterIds.bench,
        samples: [
          sample({ value: 100 }),
          sample({ measure: 'output_tokens', value: 30 }),
          sample({
            measure: 'cost_usd',
            value: 0.25,
            model: 'claude-haiku-4-5',
          }),
          sample({ measure: 'cache_read_tokens', value: 900 }),
          sample({ measure: 'cache_creation_tokens', value: 40 }),
        ],
      });
      await usage.record({
        reportedBy: reporterIds.other,
        samples: [sample({ value: 5 })],
      });

      const totals = await usage.totalsFor({
        sessions: [
          { reportedBy: reporterIds.bench, sessionId: 'session-a' },
          { reportedBy: reporterIds.bench, sessionId: 'unknown' },
        ],
      });

      expect(totals).toEqual([
        {
          reportedBy: reporterIds.bench,
          sessionId: 'session-a',
          usage: {
            inputTokens: 100,
            outputTokens: 30,
            cacheReadTokens: 900,
            cacheCreationTokens: 40,
            costUsd: 0.25,
            models: ['claude-haiku-4-5', 'claude-opus-4-5'],
          },
        },
      ]);
    });
  },
);
