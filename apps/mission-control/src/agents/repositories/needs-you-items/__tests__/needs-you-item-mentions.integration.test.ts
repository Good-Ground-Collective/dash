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
import { DrizzleNeedsYouItemMentions } from '#src/agents/repositories/needs-you-items/needs-you-item-mentions.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const mention = {
  provider: 'github',
  externalId: 'IC_1',
  author: 'grace-example',
  excerpt: 'Could you look?',
  url: 'https://github.com/acme/app/issues/1',
  subject: 'acme/app#1',
  urgency: 3,
};

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;
let items: TwoWorkspaceItems;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_mention_workspaces',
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
  'A mention read in two workspaces, seen from $here',
  ({ viewing }) => {
    const hidden =
      viewing === otherWorkspaceId ? foundingWorkspaceId : otherWorkspaceId;

    it('raises and closes a mention read in both without touching the other', async () => {
      const mentions = new DrizzleNeedsYouItemMentions({
        database: GithubRecordsDatabase.required(store).database,
      });
      const raise = (workspaceId: string) =>
        mentions.raise({ userId: adaId, workspaceId, mention });

      await expect(raise(viewing)).resolves.toMatchObject({ isNew: true });
      await expect(raise(hidden)).resolves.toMatchObject({ isNew: true });
      await mentions.resolve({
        userId: adaId,
        workspaceId: viewing,
        provider: mention.provider,
        externalId: mention.externalId,
      });

      await expect(items.listed(viewing)).resolves.toHaveLength(3);
      await expect(items.listed(hidden)).resolves.toHaveLength(4);
    });
  },
);
