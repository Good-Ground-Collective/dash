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
  benchSession as session,
  reporterIds,
} from '#src/agents/__tests__/support/agent-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentRecordsDatabase | undefined;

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
    await needsYou.resolveOne({
      ...session,
      agentId: null,
      reason: 'answered',
    });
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
});

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository resolving',
  () => {
    it('resolves one row without touching its subagents, or the whole session', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      await needsYou.open({ ...session, agentId: null, question, kind });
      await needsYou.open({ ...session, agentId: 'plan-1', question, kind });
      await needsYou.open({
        workspaceId: foundingWorkspaceId,
        reportedBy: reporterIds.other,
        sessionId: 'session-1',
        agentId: null,
        question,
        kind,
      });

      const one = await needsYou.resolveOne({
        ...session,
        agentId: null,
        reason: 'answered',
      });
      const rest = await needsYou.resolveSession({
        ...session,
        reason: 'session_ended',
      });
      const again = await needsYou.resolveSession({
        ...session,
        reason: 'session_ended',
      });

      expect(one).toMatchObject([{ agentId: null }]);
      expect(one[0]?.resolvedAt).not.toBeNull();
      expect(rest).toMatchObject([{ agentId: 'plan-1' }]);
      expect(again).toEqual([]);
      expect(await needsYou.listOpen(viewer)).toMatchObject([
        { reportedBy: reporterIds.other },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository resolving by id',
  () => {
    it('resolves only the item with that id, once, and never the item that holds its session slot', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      const first = await needsYou.open({
        ...session,
        agentId: null,
        question,
        kind,
      });
      await needsYou.resolveOne({
        ...session,
        agentId: null,
        reason: 'session_ended',
      });
      const second = await needsYou.open({
        ...session,
        agentId: null,
        question,
        kind,
      });

      const stale = await needsYou.resolveItem({
        id: first?.id ?? '',
        reason: 'answered',
      });
      const current = await needsYou.resolveItem({
        id: second?.id ?? '',
        reason: 'answered',
      });
      const again = await needsYou.resolveItem({
        id: second?.id ?? '',
        reason: 'answered',
      });

      expect(stale).toEqual([]);
      expect(current).toMatchObject([{ id: second?.id }]);
      expect(current[0]?.resolvedAt).not.toBeNull();
      expect(again).toEqual([]);
    });
  },
);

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

      const resolved = await needsYou.resolveStopped({
        ...session,
        reason: 'resumed',
      });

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

    it('lists open items newest first, even within one millisecond', async () => {
      const records = AgentRecordsDatabase.required(store);
      const agentIds = ['a', 'b', 'c', 'd', 'e', 'f'];
      await records.openInOrder(
        agentIds.map((agentId) => ({ ...session, agentId, question, kind })),
        0.000_05,
      );

      const items = await records.needsYou.listOpen(viewer);

      expect(items).toMatchObject(
        agentIds.toReversed().map((agentId) => ({ agentId })),
      );
    });

    it('lists at most the 100 newest open items', async () => {
      const records = AgentRecordsDatabase.required(store);
      await records.openInOrder(
        Array.from({ length: 101 }, (_, index) => ({
          ...session,
          agentId: `agent-${index}`,
          question,
          kind,
        })),
      );

      const items = await records.needsYou.listOpen(viewer);

      expect(items).toHaveLength(100);
      expect(items[0]).toMatchObject({ agentId: 'agent-100' });
      expect(items.at(-1)).toMatchObject({ agentId: 'agent-1' });
    });
  },
);

const subagentItem = { ...session, agentId: 'plan-1', question, kind };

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

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository dismissal',
  () => {
    it('dismisses only a stopped_responding item, finds it afterwards, and opens a new one for a later loss', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      const asked = await needsYou.open({
        ...session,
        agentId: 'plan-1',
        question,
        kind,
      });
      const lost = await needsYou.open({
        ...session,
        agentId: null,
        question: null,
        kind: 'stopped_responding',
      });

      const lostId = lost?.id ?? '';
      const refused = await needsYou.dismissStopped({ id: asked?.id ?? '' });
      const dismissed = await needsYou.dismissStopped({ id: lostId });
      const again = await needsYou.dismissStopped({ id: lostId });
      const found = await needsYou.findAgentItem({ ...session, id: lostId });
      const lostAgain = await needsYou.open({
        ...session,
        agentId: null,
        question: null,
        kind: 'stopped_responding',
      });

      expect([refused, again]).toEqual([[], []]);
      expect(dismissed).toMatchObject([{ id: lost?.id }]);
      expect(found).toMatchObject({
        id: lost?.id,
        resolvedAt: expect.any(String),
      });
      expect(lostAgain?.id).not.toBe(lost?.id);
      expect(await needsYou.listOpen(viewer)).toMatchObject([
        { id: lostAgain?.id },
        { id: asked?.id },
      ]);
    });
  },
);
