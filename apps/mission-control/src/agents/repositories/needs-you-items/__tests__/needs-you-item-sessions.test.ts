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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentRecordsDatabase | undefined;

const session = {
  reportedBy: reporterIds.bench,
  sessionId: 'session-1',
  workspaceId: foundingWorkspaceId,
};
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
  hue: 'blue',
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
      const resolved = await needsYou.resolveSession({
        transaction: AgentRecordsDatabase.required(store).database.system,
        ...session,
        reason: 'session_ended',
      });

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
        workspaceId: foundingWorkspaceId,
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

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository session summary',
  () => {
    it('carries what the session’s own row last said, with its short summary only while that text stands', async () => {
      const { needsYou, heartbeats, sessions } =
        AgentRecordsDatabase.required(store);
      await heartbeats.record(
        AgentRecordsDatabase.record({
          seq: 1,
          sessionId: session.sessionId,
          summary: 'A long account of the work.',
        }),
      );
      await sessions.saveShortSummary({
        ...session,
        source: 'A long account of the work.',
        text: 'Did the work.',
      });
      const subagent = { ...session, agentId: 'plan-1', question, kind };

      const opened = await needsYou.open(subagent);

      expect(opened?.sessionSummary).toEqual({
        text: 'A long account of the work.',
        shortText: 'Did the work.',
      });
      await heartbeats.record(
        AgentRecordsDatabase.record({
          seq: 2,
          sessionId: session.sessionId,
          summary: 'A newer account.',
        }),
      );
      expect(await needsYou.listOpen(viewer)).toMatchObject([
        { sessionSummary: { text: 'A newer account.', shortText: null } },
      ]);
    });

    it('carries none when the session has said nothing of its own', async () => {
      const { needsYou, heartbeats } = AgentRecordsDatabase.required(store);
      await heartbeats.record(
        AgentRecordsDatabase.record({
          seq: 1,
          sessionId: session.sessionId,
          agentId: 'plan-1',
          summary: 'Only the subagent spoke.',
        }),
      );

      const opened = await needsYou.open(subagentItem);

      expect(opened?.sessionSummary).toBeNull();
    });
  },
);
