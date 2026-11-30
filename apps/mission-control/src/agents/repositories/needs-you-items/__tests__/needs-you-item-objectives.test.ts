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
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentRecordsDatabase | undefined;

const session = { reportedBy: reporterIds.bench, sessionId: 'session-1' };
const question = { text: 'Which database?' };
const kind = 'needs_input' as const;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_objectives',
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
  'DrizzleNeedsYouItemRepository objective items',
  () => {
    const ada = reporterIds.bench;
    const grace = reporterIds.other;

    it('holds at most one open item per person and node, and opens another once it resolves', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);

      const first = await needsYou.openForObjective({
        userId: ada,
        nodeId: 'node-1',
        title: 'Ship it',
      });
      const repeat = await needsYou.openForObjective({
        userId: ada,
        nodeId: 'node-1',
        title: 'Ship it',
      });
      const hers = await needsYou.openForObjective({
        userId: grace,
        nodeId: 'node-1',
        title: null,
      });
      const resolved = await needsYou.resolveForObjective({
        userId: ada,
        nodeId: 'node-1',
      });
      const reopened = await needsYou.openForObjective({
        userId: ada,
        nodeId: 'node-1',
        title: null,
      });

      expect(first).toMatchObject({
        kind: 'orphaned_objective',
        objective: { nodeId: 'node-1', title: 'Ship it' },
        resolvedAt: null,
      });
      expect(repeat).toBeNull();
      expect(hers).toMatchObject({ objective: { title: null } });
      expect(resolved).toMatchObject([{ id: first?.id }]);
      expect(resolved[0]?.resolvedAt).not.toBeNull();
      expect(reopened?.id).not.toBe(first?.id);
    });

    it('resolves nothing for another person or an unknown node', async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      await needsYou.openForObjective({
        userId: ada,
        nodeId: 'node-1',
        title: null,
      });

      expect(
        await needsYou.resolveForObjective({ userId: grace, nodeId: 'node-1' }),
      ).toEqual([]);
      expect(
        await needsYou.resolveForObjective({ userId: ada, nodeId: 'node-2' }),
      ).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemRepository listing objective items',
  () => {
    const ada = reporterIds.bench;
    const grace = reporterIds.other;

    it("lists a person's own objective items beside every agent item and never another person's", async () => {
      const { needsYou } = AgentRecordsDatabase.required(store);
      await needsYou.open({ ...session, agentId: null, question, kind });
      await needsYou.openForObjective({
        userId: ada,
        nodeId: 'mine',
        title: 'Mine',
      });
      await needsYou.openForObjective({
        userId: grace,
        nodeId: 'hers',
        title: 'Hers',
      });

      const items = await needsYou.listOpen({ userId: ada });

      expect(items.map((item) => item.kind).toSorted()).toEqual([
        'needs_input',
        'orphaned_objective',
      ]);
      expect(
        items.filter((item) => item.kind === 'orphaned_objective'),
      ).toMatchObject([{ objective: { nodeId: 'mine' } }]);
    });
  },
);

describe.skipIf(databaseUrl === null)('needs_you_item_subject_check', () => {
  it('rejects an objective row that carries a session', async () => {
    const { database } = AgentRecordsDatabase.required(store);

    await expect(
      database.orm.insert(needsYouItemTable).values({
        kind: 'orphaned_objective',
        ownerUserId: reporterIds.bench,
        nodeId: 'node-1',
        sessionId: 'session-1',
      }),
    ).rejects.toMatchObject({
      cause: { constraint: 'needs_you_item_subject_check' },
    });
  });

  it('rejects an agent row that carries an owner', async () => {
    const { database } = AgentRecordsDatabase.required(store);

    await expect(
      database.orm.insert(needsYouItemTable).values({
        kind: 'needs_input',
        reportedBy: reporterIds.bench,
        sessionId: 'session-1',
        ownerUserId: reporterIds.bench,
      }),
    ).rejects.toMatchObject({
      cause: { constraint: 'needs_you_item_subject_check' },
    });
  });
});
