import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import {
  AgentRecordsDatabase,
  reporterIds,
} from '#src/agents/__tests__/support/agent-records-database.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { RecordedSessionSummaryRequests } from '#src/agents/__tests__/support/recorded-session-summary-requests.ts';
import { reportedBy } from '#src/agents/__tests__/support/watchdog-scenario.ts';
import { CallerCheckedAgentHeartbeats } from '#src/agents/services/agent-heartbeats/agent-heartbeats.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

type Payload = Parameters<typeof AgentHeartbeatFixtures.message>[0];

class Reporting {
  readonly summaries = new RecordedSessionSummaryRequests();
  private readonly heartbeats: CallerCheckedAgentHeartbeats;

  constructor() {
    const liveEvents = new InProcessLiveEvents();
    this.heartbeats = new CallerCheckedAgentHeartbeats({
      repository: new InMemoryAgentRecords(),
      liveEvents,
      triage: new RulesNeedsYouTriage({
        repository: new InMemoryNeedsYouItems(),
        liveEvents,
        principals: { find: vi.fn().mockResolvedValue(null) },
        questions: new RecordedSessionQuestions(),
      }),
      summaries: this.summaries,
    });
  }

  report(payload: Payload) {
    return this.heartbeats.report({
      caller: {
        principalId: reportedBy,
        workspaceId: foundingWorkspaceId,
        keyId: 'key',
        scopes: ['heartbeat:write'],
        hue: 'blue',
        account: { kind: 'bench', benchId: 'studio-mac' },
      },
      reporterName: 'seth-laptop',
      message: AgentHeartbeatFixtures.message(payload),
    });
  }
}

describe('CallerCheckedAgentHeartbeats asking for session summaries', () => {
  it('asks when the session finishes a turn with a message', async () => {
    const reporting = new Reporting();

    await reporting.report({ seq: 0, status: 'working' });
    await reporting.report({ seq: 1, status: 'complete', summary: 'Done.' });

    expect(reporting.summaries.requested).toMatchObject([
      { status: 'complete', summary: 'Done.', agentId: null },
    ]);
  });

  it('asks when the turn ended while background work still runs', async () => {
    const reporting = new Reporting();

    await reporting.report({
      seq: 0,
      status: 'waiting',
      summary: 'Waiting on tests.',
    });

    expect(reporting.summaries.requested).toHaveLength(1);
  });

  it.each([
    ['a working heartbeat', { status: 'working' as const, summary: 'Busy.' }],
    ['a finished turn with nothing to say', { status: 'complete' as const }],
    [
      'a subagent finishing',
      { status: 'complete' as const, summary: 'Done.', agentId: 'sub-1' },
    ],
  ])('asks for none on %s', async (_label, payload) => {
    const reporting = new Reporting();

    await reporting.report({ seq: 0, ...payload });

    expect(reporting.summaries.requested).toEqual([]);
  });
});

describe('CallerCheckedAgentHeartbeats when a summary cannot be queued', () => {
  it('still stores the heartbeat and answers created', async () => {
    const reporting = new Reporting();
    reporting.summaries.failure = new Error('queue unavailable');

    const result = await reporting.report({
      seq: 0,
      status: 'complete',
      summary: 'Done.',
    });

    expect(result.outcome).toBe('created');
    expect(reporting.summaries.requested).toHaveLength(1);
  });
});

const databaseUrl = inject('databaseUrl');
let store: AgentRecordsDatabase | undefined;
const identity = {
  workspaceId: foundingWorkspaceId,
  reportedBy: reporterIds.bench,
  sessionId: 'session-a',
};

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_session_short_summaries',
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
  'DrizzleAgentSessionRepository findOwn',
  () => {
    it('finds only the session’s own row', async () => {
      const database = AgentRecordsDatabase.required(store);
      await database.heartbeats.record(
        AgentRecordsDatabase.record({
          sessionId: 'session-a',
          agentId: 'plan-1',
        }),
      );

      await expect(database.sessions.findOwn(identity)).resolves.toBeNull();

      await database.heartbeats.record(
        AgentRecordsDatabase.record({ sessionId: 'session-a', seq: 1 }),
      );

      await expect(database.sessions.findOwn(identity)).resolves.toMatchObject({
        sessionId: 'session-a',
        agentId: null,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionRepository saveShortSummary',
  () => {
    it('keeps the short summary beside the original while the original stands', async () => {
      const database = AgentRecordsDatabase.required(store);
      await database.heartbeats.record(
        AgentRecordsDatabase.record({
          sessionId: 'session-a',
          status: 'complete',
          summary: 'A long account of the fix.',
        }),
      );

      const saved = await database.sessions.saveShortSummary({
        ...identity,
        source: 'A long account of the fix.',
        text: 'Fixed it.',
      });

      expect(saved).toMatchObject({
        summary: 'A long account of the fix.',
        shortSummary: 'Fixed it.',
      });
      await database.heartbeats.record(
        AgentRecordsDatabase.record({ sessionId: 'session-a', seq: 1 }),
      );
      await expect(database.sessions.findOwn(identity)).resolves.toMatchObject({
        shortSummary: 'Fixed it.',
      });
    });

    it('stops showing it once a newer summary arrives, and refuses text that is gone', async () => {
      const database = AgentRecordsDatabase.required(store);
      await database.heartbeats.record(
        AgentRecordsDatabase.record({
          sessionId: 'session-a',
          summary: 'First.',
        }),
      );
      await database.sessions.saveShortSummary({
        ...identity,
        source: 'First.',
        text: 'One.',
      });

      await database.heartbeats.record(
        AgentRecordsDatabase.record({
          sessionId: 'session-a',
          seq: 1,
          summary: 'Second.',
        }),
      );

      await expect(database.sessions.findOwn(identity)).resolves.toMatchObject({
        summary: 'Second.',
        shortSummary: null,
      });
      await expect(
        database.sessions.saveShortSummary({
          ...identity,
          source: 'First.',
          text: 'Stale.',
        }),
      ).resolves.toBeNull();
    });
  },
);
