import { and, eq } from 'drizzle-orm';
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
  otherWorkspaceId,
  TwoWorkspaceItems,
  viewedWorkspaces,
} from '#src/agents/repositories/needs-you-items/__tests__/support/workspaces/two-workspace-items.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;
let items: TwoWorkspaceItems;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_workspaces',
    });
    items = new TwoWorkspaceItems({ store });
  }
});

beforeEach(async () => {
  if (store === undefined) return;
  await items.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null).each(viewedWorkspaces)(
  'Needs you items read from $here',
  ({ viewing }) => {
    const hidden =
      viewing === otherWorkspaceId ? foundingWorkspaceId : otherWorkspaceId;

    it('lists its own agent item, major break and artifact card, and none of the other', async () => {
      await expect(items.listed(viewing)).resolves.toEqual(
        Object.values(items.in(viewing)).toSorted(),
      );
    });

    it('finds no agent item of the other workspace to dismiss', async () => {
      const { needsYou } = GithubRecordsDatabase.required(store);
      const { agent } = items.in(hidden);

      await expect(
        needsYou.findAgentItem({ id: agent, workspaceId: viewing }),
      ).resolves.toBeNull();
      await expect(
        needsYou.findAgentItem({ id: agent, workspaceId: hidden }),
      ).resolves.toMatchObject({ id: agent });
    });

    it('dismisses no artifact card of the other workspace', async () => {
      const { needsYou } = GithubRecordsDatabase.required(store);
      const { card } = items.in(hidden);

      await expect(
        needsYou.dismissArtifactCard({
          id: card,
          userId: adaId,
          workspaceId: viewing,
        }),
      ).resolves.toEqual({ outcome: 'notFound' });
      await expect(items.listed(hidden)).resolves.toContain(card);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'A personal Needs you item of someone who left its workspace',
  () => {
    it('stays, to be listed again if they come back', async () => {
      const { database } = GithubRecordsDatabase.required(store);
      const membership = { workspaceId: otherWorkspaceId, userId: adaId };
      await database.system
        .insert(workspaceMemberTable)
        .values({ ...membership, role: 'member' });

      await database.system
        .delete(workspaceMemberTable)
        .where(
          and(
            eq(workspaceMemberTable.workspaceId, otherWorkspaceId),
            eq(workspaceMemberTable.userId, adaId),
          ),
        );

      await expect(items.listed(otherWorkspaceId)).resolves.toEqual(
        Object.values(items.in(otherWorkspaceId)).toSorted(),
      );
    });
  },
);
