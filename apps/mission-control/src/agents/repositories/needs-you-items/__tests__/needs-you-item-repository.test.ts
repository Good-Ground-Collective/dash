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
      name: 'dash_test_needs_you_item_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleNeedsYouItemRepository', () => {
  it('holds at most one open item per session or subagent, and opens another once it resolves', async () => {
    const { needsYou } = AgentRecordsDatabase.required(store);

    const first = await needsYou.open({
      ...session,
      agentId: null,
      question,
      kind,
    });
    const repeat = await needsYou.open({
      ...session,
      agentId: null,
      question,
      kind,
    });
    const subagent = await needsYou.open({
      ...session,
      agentId: 'plan-1',
      question: null,
      kind,
    });
    await needsYou.resolveOne({ ...session, agentId: null });
    const reopened = await needsYou.open({
      ...session,
      agentId: null,
      question,
      kind,
    });

    expect(first).toMatchObject({ agentId: null, question, resolvedAt: null });
    expect(repeat).toBeNull();
    expect(subagent).toMatchObject({ agentId: 'plan-1', question: null });
    expect(reopened?.id).not.toBe(first?.id);
    expect(await needsYou.listOpen(viewer)).toHaveLength(2);
  });

  it('resolves one row without touching its subagents, or the whole session', async () => {
    const { needsYou } = AgentRecordsDatabase.required(store);
    await needsYou.open({ ...session, agentId: null, question, kind });
    await needsYou.open({ ...session, agentId: 'plan-1', question, kind });
    await needsYou.open({
      reportedBy: reporterIds.other,
      sessionId: 'session-1',
      agentId: null,
      question,
      kind,
    });

    const one = await needsYou.resolveOne({ ...session, agentId: null });
    const rest = await needsYou.resolveSession(session);
    const again = await needsYou.resolveSession(session);

    expect(one).toMatchObject([{ agentId: null }]);
    expect(one[0]?.resolvedAt).not.toBeNull();
    expect(rest).toMatchObject([{ agentId: 'plan-1' }]);
    expect(again).toEqual([]);
    expect(await needsYou.listOpen(viewer)).toMatchObject([
      { reportedBy: reporterIds.other },
    ]);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository kind',
  () => {
    it('carries an item’s kind, and resolves only a session’s stopped_responding item on request', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      const asked = await needsYou.open({
        ...session,
        agentId: 'plan-1',
        question,
        kind,
      });
      const stopped = await needsYou.open({
        ...session,
        agentId: null,
        question: null,
        kind: 'stopped_responding',
      });

      const resolved = await needsYou.resolveStopped(session);

      expect(asked?.kind).toBe('needs_input');
      expect(stopped).toMatchObject({
        kind: 'stopped_responding',
        agentId: null,
        question: null,
      });
      expect(resolved).toMatchObject([{ id: stopped?.id }]);
      expect(await needsYou.listOpen(viewer)).toMatchObject([
        { id: asked?.id },
      ]);
    });

    it('lists open items newest first', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      await needsYou.open({ ...session, agentId: 'a', question, kind });
      await needsYou.open({ ...session, agentId: 'b', question, kind });

      const items = await needsYou.listOpen(viewer);

      expect(items).toMatchObject([{ agentId: 'b' }, { agentId: 'a' }]);
    });

    it('lists at most the 100 newest open items', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      for (let index = 0; index < 101; index += 1) {
        await needsYou.open({
          ...session,
          agentId: `agent-${index}`,
          question,
          kind,
        });
      }

      const items = await needsYou.listOpen(viewer);

      expect(items).toHaveLength(100);
      expect(items[0]).toMatchObject({ agentId: 'agent-100' });
      expect(items.at(-1)).toMatchObject({ agentId: 'agent-1' });
    });
  },
);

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

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository ended sessions',
  () => {
    it.each(['complete', 'failed', 'error'] as const)(
      'opens no subagent item once the session itself is %s, but still opens the session’s own',
      async (status) => {
        const { needsYou, heartbeats } = AgentRecordsDatabase.required(store);
        await heartbeats.record(
          AgentRecordsDatabase.record({
            seq: 1,
            status,
            sessionId: session.sessionId,
          }),
        );

        const subagent = await needsYou.open({
          ...session,
          agentId: 'plan-1',
          question,
          kind,
        });
        const own = await needsYou.open({
          ...session,
          agentId: null,
          question: null,
          kind: 'stopped_responding',
        });

        expect(subagent).toBeNull();
        expect(own).toMatchObject({ agentId: null });
      },
    );

    it('opens a subagent item while the session is still working', async () => {
      const { needsYou, heartbeats } = AgentRecordsDatabase.required(store);
      await heartbeats.record(
        AgentRecordsDatabase.record({
          seq: 1,
          status: 'working',
          sessionId: session.sessionId,
        }),
      );

      const subagent = await needsYou.open(subagentItem);

      expect(subagent).toMatchObject({ agentId: 'plan-1' });
    });
  },
);
