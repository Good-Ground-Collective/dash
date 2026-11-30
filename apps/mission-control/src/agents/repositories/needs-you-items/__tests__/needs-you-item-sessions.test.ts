import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { viewer } from '#src/agents/__tests__/support/needs-you-viewer.ts';
import {
  AgentRecordsDatabase,
  reporterIds,
} from '#src/agents/__tests__/support/agent-records-database.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentRecordsDatabase | undefined;

const session = { reportedBy: reporterIds.bench, sessionId: 'session-1' };
const question = { text: 'Which database?' };
const kind = 'needs_input' as const;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_sessions',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

const subagentItem = { ...session, agentId: 'plan-1', question, kind };

const where = {
  harness: 'claude-code',
  machine: 'studio-mini',
  benchId: 'studio-mac',
  reporterName: 'seth-laptop',
};

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository where',
  () => {
    it('carries where the session runs when opening, listing and resolving', async () => {
      const { needsYou, heartbeats } = AgentRecordsDatabase.required(store);
      await heartbeats.record(
        AgentRecordsDatabase.record({
          seq: 1,
          sessionId: session.sessionId,
          machine: 'studio-mini',
        }),
      );

      const opened = await needsYou.open(subagentItem);
      const listed = await needsYou.listOpen(viewer);
      const resolved = await needsYou.resolveSession(session);

      expect(opened).toMatchObject({ where });
      expect(listed).toMatchObject([{ where }]);
      expect(resolved).toMatchObject([{ where }]);
    });

    it('takes where from a subagent’s row when the session has no row of its own, without a machine', async () => {
      const { needsYou, heartbeats } = AgentRecordsDatabase.required(store);
      await heartbeats.record(
        AgentRecordsDatabase.record({
          seq: 1,
          sessionId: session.sessionId,
          agentId: 'plan-1',
          machine: 'studio-mini',
        }),
      );

      const opened = await needsYou.open(subagentItem);

      expect(opened?.where).toEqual({ ...where, machine: null });
      expect(await needsYou.listOpen(viewer)).toMatchObject([
        { where: { ...where, machine: null } },
      ]);
    });

    it('prefers the session’s own row over a subagent’s', async () => {
      const { needsYou, heartbeats } = AgentRecordsDatabase.required(store);
      await heartbeats.record(
        AgentRecordsDatabase.record({
          seq: 1,
          sessionId: session.sessionId,
          agentId: 'plan-1',
          harness: 'subagent-harness',
        }),
      );
      await heartbeats.record(
        AgentRecordsDatabase.record({
          seq: 2,
          sessionId: session.sessionId,
          machine: 'studio-mini',
        }),
      );

      const opened = await needsYou.open(subagentItem);

      expect(opened?.where).toEqual(where);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository without where',
  () => {
    it('has no where when the session has no rows for the reporting key', async () => {
      const { needsYou, heartbeats } = AgentRecordsDatabase.required(store);
      await heartbeats.record(
        AgentRecordsDatabase.record(
          { seq: 1, sessionId: 'session-1' },
          { reportedBy: reporterIds.other },
        ),
      );

      const noRows = await needsYou.open(subagentItem);

      expect(noRows?.where).toBeNull();
      expect(await needsYou.listOpen(viewer)).toMatchObject([
        { id: noRows?.id, where: null },
      ]);
      const other = await needsYou.open({
        reportedBy: reporterIds.other,
        sessionId: 'session-1',
        agentId: null,
        question,
        kind,
      });
      expect(other?.where).toMatchObject({ harness: 'claude-code' });
    });
  },
);
