import { everyFoundingSessionFilter } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { sql } from 'drizzle-orm';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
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
  otherWorkspaceId,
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

const asBench = {
  reportedBy: reporterIds.bench,
  workspaceId: foundingWorkspaceId,
};

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionUsageRepository record',
  () => {
    it('adds up intervals that start at different times and replaces a reading of the same interval only with a later one', async () => {
      const { usage } = AgentRecordsDatabase.required(store);
      await usage.record({
        ...asBench,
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
        ...asBench,
        samples: [
          sample({ value: 7, timeUnixNano: firstStart + 5_000_000_000n }),
        ],
      });
      const later = await usage.record({
        ...asBench,
        samples: [
          sample({ value: 120, timeUnixNano: firstStart + 20_000_000_000n }),
        ],
      });

      expect(stale).toEqual([]);
      expect(later).toMatchObject([
        { sessionId: 'session-a', usage: { inputTokens: 170 } },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionUsageRepository record requests',
  () => {
    it('keeps the later of two samples for one interval in a single request', async () => {
      const { usage } = AgentRecordsDatabase.required(store);

      const totals = await usage.record({
        ...asBench,
        samples: [
          sample({ value: 120, timeUnixNano: firstStart + 20_000_000_000n }),
          sample({ value: 100 }),
          sample({
            measure: 'output_tokens',
            value: 3,
            timeUnixNano: firstStart + 1n,
          }),
        ],
      });

      expect(totals).toMatchObject([
        {
          sessionId: 'session-a',
          usage: { inputTokens: 120, outputTokens: 3 },
        },
      ]);
    });

    it('changes nothing when the same request is retried', async () => {
      const { usage } = AgentRecordsDatabase.required(store);
      const samples = [
        sample({ value: 100 }),
        sample({ sessionId: 'session-b' }),
      ];
      const request = { ...asBench, samples };

      await usage.record(request);
      const retried = await usage.record(request);

      expect(retried).toEqual([]);
    });

    it('answers only the sessions whose rows changed', async () => {
      const { usage } = AgentRecordsDatabase.required(store);
      await usage.record({
        ...asBench,
        samples: [sample({}), sample({ sessionId: 'session-b' })],
      });

      const changed = await usage.record({
        ...asBench,
        samples: [
          sample({}),
          sample({
            sessionId: 'session-b',
            value: 9,
            timeUnixNano: firstStart + 30_000_000_000n,
          }),
        ],
      });

      expect(changed).toMatchObject([
        { sessionId: 'session-b', usage: { inputTokens: 9 } },
      ]);
    });

    it('answers nothing for a request with no samples', async () => {
      const { usage } = AgentRecordsDatabase.required(store);

      expect(await usage.record({ ...asBench, samples: [] })).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionUsageRepository sessions',
  () => {
    it('keeps usage for a session no heartbeat has described', async () => {
      const { usage, sessions } = AgentRecordsDatabase.required(store);

      await usage.record({
        ...asBench,
        samples: [sample({ sessionId: 'not-yet-seen' })],
      });

      expect(
        await sessions.listUpdatedSince(everyFoundingSessionFilter),
      ).toEqual([]);
      expect(
        await usage.totalsFor({
          workspaceId: foundingWorkspaceId,
          sessions: [
            { reportedBy: reporterIds.bench, sessionId: 'not-yet-seen' },
          ],
        }),
      ).toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionUsageRepository workspaces',
  () => {
    it('keeps the workspace the usage was reported in', async () => {
      const { usage, database } = AgentRecordsDatabase.required(store);

      await usage.record({
        reportedBy: reporterIds.other,
        workspaceId: otherWorkspaceId,
        samples: [sample({})],
      });

      const rows = await database.system.execute(
        sql`select workspace_id as "workspaceId" from agent_session_usage`,
      );
      expect(rows.rows).toEqual([{ workspaceId: otherWorkspaceId }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionUsageRepository totalsFor',
  () => {
    it('totals each measure and model, and keeps principals apart', async () => {
      const { usage } = AgentRecordsDatabase.required(store);
      await usage.record({
        ...asBench,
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
        workspaceId: foundingWorkspaceId,
        samples: [sample({ value: 5 })],
      });

      const totals = await usage.totalsFor({
        workspaceId: foundingWorkspaceId,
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

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionUsageRepository deleteUpdatedBefore',
  () => {
    it('deletes a session once all its rows are older than the cutoff, keeps a session with any recent row whole, and leaves their totals unchanged', async () => {
      const database = AgentRecordsDatabase.required(store);
      const { usage } = database;
      const day = 24 * 60 * 60 * 1000;
      await usage.record({
        ...asBench,
        samples: [
          sample({ sessionId: 'old-session', value: 7 }),
          sample({ sessionId: 'mixed-session', value: 11 }),
          sample({
            sessionId: 'mixed-session',
            measure: 'output_tokens',
            value: 13,
          }),
          sample({ sessionId: 'recent-session', value: 100 }),
          sample({
            sessionId: 'recent-session',
            measure: 'output_tokens',
            value: 30,
          }),
        ],
      });
      await database.usageChangedAt({
        sessionId: 'old-session',
        at: new Date(Date.now() - 31 * day),
      });
      await database.usageChangedAt({
        sessionId: 'mixed-session',
        measure: 'input_tokens',
        at: new Date(Date.now() - 31 * day),
      });

      const deleted = await usage.deleteUpdatedBefore({
        cutoff: new Date(Date.now() - 30 * day),
      });

      expect(deleted).toBe(1);
      expect(
        await usage.totalsFor({
          workspaceId: foundingWorkspaceId,
          sessions: [
            { reportedBy: reporterIds.bench, sessionId: 'old-session' },
            { reportedBy: reporterIds.bench, sessionId: 'mixed-session' },
            { reportedBy: reporterIds.bench, sessionId: 'recent-session' },
          ],
        }),
      ).toMatchObject([
        {
          sessionId: 'mixed-session',
          usage: { inputTokens: 11, outputTokens: 13 },
        },
        {
          sessionId: 'recent-session',
          usage: { inputTokens: 100, outputTokens: 30 },
        },
      ]);
    });
  },
);
