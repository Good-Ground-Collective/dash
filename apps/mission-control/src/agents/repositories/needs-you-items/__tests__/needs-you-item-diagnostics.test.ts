import { eq } from 'drizzle-orm';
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
import { viewer } from '#src/agents/__tests__/support/needs-you-viewer.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentRecordsDatabase | undefined;

const session = { reportedBy: reporterIds.bench, sessionId: 'session-1' };
const question = { text: 'Which database?' };
const now = new Date('2026-12-04T12:00:00.000Z');
const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_diagnostics',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

class Items {
  static async ask(agentId: string, sessionId = session.sessionId) {
    const item = await AgentRecordsDatabase.required(store).needsYou.open({
      workspaceId: foundingWorkspaceId,
      ...session,
      sessionId,
      agentId,
      question,
      kind: 'needs_input',
    });
    if (item === null) throw new TypeError('The question was not opened');
    return item;
  }

  static async lose(sessionId: string) {
    const item = await AgentRecordsDatabase.required(store).needsYou.open({
      workspaceId: foundingWorkspaceId,
      ...session,
      sessionId,
      agentId: null,
      question: null,
      kind: 'stopped_responding',
    });
    if (item === null) throw new TypeError('The item was not opened');
    return item;
  }

  static async openedAt(props: { id: string; at: Date }): Promise<void> {
    await AgentRecordsDatabase.required(store)
      .database.system.update(needsYouItemTable)
      .set({ openedAt: props.at })
      .where(eq(needsYouItemTable.id, props.id));
  }

  static async reasons(): Promise<Record<string, string | null>> {
    const rows = await AgentRecordsDatabase.required(store)
      .database.system.select({
        sessionId: needsYouItemTable.sessionId,
        agentId: needsYouItemTable.agentId,
        resolvedReason: needsYouItemTable.resolvedReason,
      })
      .from(needsYouItemTable);
    return Object.fromEntries(
      rows.map((row) => [
        `${row.sessionId}/${row.agentId}`,
        row.resolvedReason,
      ]),
    );
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository resolved reasons of questions',
  () => {
    it('keeps the reason a question is resolved for, and none while it is open', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      await Items.ask('answered');
      await Items.ask('ended');
      await Items.ask('waiting', 'session-2');
      await needsYou.resolveOne({
        transaction: AgentRecordsDatabase.required(store).database.system,
        ...session,
        agentId: 'answered',
        reason: 'answered',
      });
      await needsYou.resolveSession({
        transaction: AgentRecordsDatabase.required(store).database.system,
        ...session,
        reason: 'session_ended',
      });

      expect(await Items.reasons()).toEqual({
        'session-1/answered': 'answered',
        'session-1/ended': 'session_ended',
        'session-2/waiting': null,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository resolved reasons of lost agents',
  () => {
    it('keeps resumed when the session responds again and dismissed when the person dismisses it', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      const dismissed = await Items.lose('lost-1');
      await Items.lose('lost-2');
      await needsYou.dismissStopped({
        workspaceId: foundingWorkspaceId,
        id: dismissed.id,
      });
      await needsYou.resolveStopped({
        transaction: AgentRecordsDatabase.required(store).database.system,
        ...session,
        sessionId: 'lost-2',
        reason: 'resumed',
      });

      const reasons = Object.values(await Items.reasons());

      expect(reasons.toSorted()).toEqual(['dismissed', 'resumed']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository agent questions since a moment',
  () => {
    it('lists questions opened in the window and still-open older ones, newest first, with why each closed', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      const recent = await Items.ask('recent');
      const olderOpen = await Items.ask('older-open');
      const olderClosed = await Items.ask('older-closed');
      const closed = await Items.ask('closed');
      for (const agentId of ['older-closed', 'closed']) {
        await needsYou.resolveOne({
          transaction: AgentRecordsDatabase.required(store).database.system,
          ...session,
          agentId,
          reason: 'answered',
        });
      }
      const dayBeforeWindow = new Date(since.getTime() - 86_400_000);
      await Items.openedAt({
        id: recent.id,
        at: new Date(now.getTime() - 6e4),
      });
      await Items.openedAt({
        id: closed.id,
        at: new Date(now.getTime() - 12e4),
      });
      await Items.openedAt({ id: olderOpen.id, at: dayBeforeWindow });
      await Items.openedAt({ id: olderClosed.id, at: dayBeforeWindow });

      const listed = await needsYou.agentQuestionsSince({
        workspaceId: foundingWorkspaceId,
        since,
      });

      expect(
        listed.map(({ item, resolvedReason }) => [
          item.agentId,
          resolvedReason,
        ]),
      ).toEqual([
        ['recent', null],
        ['closed', 'answered'],
        ['older-open', null],
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository agent questions for everyone',
  () => {
    it('lists every agent question, as Needs you lists them, and only questions', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      await Items.ask('mine');
      await needsYou.open({
        workspaceId: foundingWorkspaceId,
        reportedBy: reporterIds.other,
        sessionId: 'elsewhere',
        agentId: null,
        question,
        kind: 'needs_input',
      });
      await Items.lose('lost');

      const listed = await needsYou.agentQuestionsSince({
        workspaceId: foundingWorkspaceId,
        since,
      });

      expect(listed.map(({ item }) => item.reportedBy).toSorted()).toEqual(
        [reporterIds.bench, reporterIds.other].toSorted(),
      );
      expect(await needsYou.listOpen(viewer)).toHaveLength(3);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository retired kinds',
  () => {
    it('counts the lost agents opened in the window, and no Jira due issue for a person with none', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      const recent = await Items.lose('lost-recent');
      const stale = await Items.lose('lost-stale');
      await Items.ask('asking');
      await Items.openedAt({
        id: stale.id,
        at: new Date(since.getTime() - 6e4),
      });
      await Items.openedAt({ id: recent.id, at: now });

      expect(
        await needsYou.retiredSince({
          workspaceId: foundingWorkspaceId,
          userId: reporterIds.bench,
          since,
        }),
      ).toEqual({ lostAgents: 1, jiraDue: 0 });
    });
  },
);
