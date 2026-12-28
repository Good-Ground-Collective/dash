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
  DrizzleNeedsYouItemMentions,
  type MentionItemSubject,
} from '#src/agents/repositories/needs-you-items/needs-you-item-mentions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const mention: MentionItemSubject = {
  provider: 'github',
  externalId: 'IC_default',
  author: 'grace-example',
  excerpt: 'Could @ada-example take a look at this?',
  url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
  subject: 'acme-widgets/storefront#3 Fix the cart',
  urgency: 4,
};
const mentionKey = { provider: 'github', externalId: 'IC_default' };

class Held {
  static items(): DrizzleNeedsYouItemMentions {
    return new DrizzleNeedsYouItemMentions({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  static open(userId: string) {
    return GithubRecordsDatabase.required(store).needsYou.listOpen({
      workspaceId: foundingWorkspaceId,
      userId,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_mentions',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.database.system.delete(needsYouItemTable);
  await store?.database.system
    .delete(userTable)
    .where(eq(userTable.id, graceId));
  await store?.database.system
    .insert(userTable)
    .values({ id: graceId, name: 'Grace', email: 'grace@example.com' });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('Mention items opened', () => {
  it('opens an item that shows the author, excerpt, link and urgency', async () => {
    const change = await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention,
    });

    expect(change).toMatchObject({
      isNew: true,
      item: {
        kind: 'mention',
        mention: {
          provider: 'github',
          author: 'grace-example',
          excerpt: 'Could @ada-example take a look at this?',
          url: mention.url,
          subject: mention.subject,
          urgency: 4,
        },
        resolvedAt: null,
      },
    });
  });

  it('lists it for its person only, with the other Needs you items', async () => {
    await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention,
    });

    expect((await Held.open(adaId)).map(({ kind }) => kind)).toEqual([
      'mention',
    ]);
    expect(await Held.open(graceId)).toEqual([]);
  });

  it('opens the same mention separately for two people', async () => {
    await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention,
    });
    await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: graceId,
      mention,
    });

    expect(await Held.open(adaId)).toHaveLength(1);
    expect(await Held.open(graceId)).toHaveLength(1);
  });
});

describe.skipIf(databaseUrl === null)('Mention items kept up to date', () => {
  it('keeps one open item per person and mention, updating it when what it shows changed', async () => {
    const first = await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention,
    });

    const same = await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention,
    });
    const updated = await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention: { ...mention, urgency: 5, excerpt: 'Urgent: @ada-example?' },
    });

    expect(same).toBeNull();
    expect(updated).toMatchObject({
      isNew: false,
      item: {
        id: first?.item.id,
        mention: { urgency: 5, excerpt: 'Urgent: @ada-example?' },
      },
    });
    expect(await Held.open(adaId)).toHaveLength(1);
  });
});

describe.skipIf(databaseUrl === null)('Mention items resolved', () => {
  it('resolves the item, and opens a new one if the mention is raised again', async () => {
    const opened = await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention,
    });

    const resolved = await Held.items().resolve({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      ...mentionKey,
    });
    const none = await Held.items().resolve({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      ...mentionKey,
    });
    const reopened = await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention,
    });

    expect(resolved).toMatchObject([
      { id: opened?.item.id, resolvedAt: expect.any(String) },
    ]);
    expect(none).toEqual([]);
    expect(reopened).toMatchObject({ isNew: true });
    expect(reopened?.item.id).not.toBe(opened?.item.id);
  });

  it('resolves only the person’s own item', async () => {
    await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      mention,
    });
    await Held.items().raise({
      workspaceId: foundingWorkspaceId,
      userId: graceId,
      mention,
    });

    await Held.items().resolve({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      ...mentionKey,
    });

    expect(await Held.open(adaId)).toEqual([]);
    expect(await Held.open(graceId)).toHaveLength(1);
  });
});
