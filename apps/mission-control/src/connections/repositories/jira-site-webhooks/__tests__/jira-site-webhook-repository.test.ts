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

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { DrizzleJiraSiteWebhookRepository } from '#src/connections/repositories/jira-site-webhooks/jira-site-webhook-repository.ts';
import { jiraSiteWebhookTable } from '#src/connections/repositories/jira-site-webhooks/jira-site-webhooks-table.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
const connectionId = '00000000-0000-4000-8000-0000000000f1';
const hookId = '00000000-0000-4000-8000-0000000000e1';
const otherHookId = '00000000-0000-4000-8000-0000000000e2';
const site = 'example-synthetic.atlassian.net';
let store: GithubRecordsDatabase | undefined;

class Stored {
  static webhooks() {
    return new DrizzleJiraSiteWebhookRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  static async save(
    props: Partial<
      Parameters<DrizzleJiraSiteWebhookRepository['save']>[0]
    > = {},
  ) {
    return Stored.webhooks().save({
      hookId,
      workspaceId: foundingWorkspaceId,
      site,
      sealedSecret: 'v1.first',
      ...props,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_jira_site_webhooks',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) {
    return;
  }
  const { system } = store.database;
  await system.delete(jiraSiteWebhookTable);
  await store.reset();
  await system
    .insert(workspaceTable)
    .values({ id: otherWorkspaceId, name: 'Other' })
    .onConflictDoNothing();
});

afterAll(async () => {
  await store?.database.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraSiteWebhookRepository',
  () => {
    it('finds a saved webhook by its hook and by its site', async () => {
      const saved = await Stored.save();

      expect(saved).toEqual({
        hookId,
        workspaceId: foundingWorkspaceId,
        site,
        sealedSecret: 'v1.first',
        jiraWebhookId: null,
        registeredBy: null,
        registeredAt: null,
        rotatedAt: null,
        lastDeliveryAt: null,
        lastDeliveryEvent: null,
      });
      expect(await Stored.webhooks().findByHook({ hookId })).toEqual(saved);
      expect(
        await Stored.webhooks().findBySite({
          workspaceId: foundingWorkspaceId,
          site,
        }),
      ).toEqual(saved);
    });

    it('finds nothing for an unknown hook or one that is not a uuid', async () => {
      expect(
        await Stored.webhooks().findByHook({ hookId: otherHookId }),
      ).toBeNull();
      expect(
        await Stored.webhooks().findByHook({ hookId: 'not-a-hook' }),
      ).toBeNull();
    });

    it('keeps one webhook for each workspace and site', async () => {
      await Stored.save();

      expect(await Stored.save({ hookId: otherHookId })).toBeNull();
      expect(
        await Stored.save({
          hookId: otherHookId,
          workspaceId: otherWorkspaceId,
        }),
      ).toMatchObject({ hookId: otherHookId });
    });

    it('replaces the secret of the same hook and notes when', async () => {
      await Stored.save();

      const rotated = await Stored.save({ sealedSecret: 'v1.second' });

      expect(rotated).toMatchObject({
        hookId,
        sealedSecret: 'v1.second',
        rotatedAt: expect.any(String),
      });
    });
  },
);

describe.skipIf(databaseUrl === null)('a registered Jira site webhook', () => {
  it('notes the last delivery and the registration, and forgets who registered it with their connection', async () => {
    await Stored.save();
    const { system } = GithubRecordsDatabase.required(store).database;
    await system.insert(connectionTable).values({
      id: connectionId,
      workspaceId: foundingWorkspaceId,
      provider: 'jira',
      kind: 'guest',
      accountExternalId: 'synthetic-account-1',
      accountLogin: 'Dev Example',
      accountKind: 'user',
      accountUrl: `https://${site}`,
      connectedBy: adaId,
    });
    const at = new Date('2026-11-26T12:00:00Z');

    await Stored.webhooks().markDelivered({
      hookId,
      at,
      event: 'jira:issue_updated',
    });
    await Stored.webhooks().setRegistration({
      workspaceId: foundingWorkspaceId,
      hookId,
      jiraWebhookId: 'synthetic-webhook',
      registeredBy: connectionId,
      at,
    });
    expect(await Stored.webhooks().findByHook({ hookId })).toMatchObject({
      lastDeliveryAt: at.toISOString(),
      lastDeliveryEvent: 'jira:issue_updated',
      jiraWebhookId: 'synthetic-webhook',
      registeredBy: connectionId,
      registeredAt: at.toISOString(),
    });
    await system
      .delete(connectionTable)
      .where(eq(connectionTable.id, connectionId));

    expect(await Stored.webhooks().findByHook({ hookId })).toMatchObject({
      registeredBy: null,
      jiraWebhookId: 'synthetic-webhook',
    });
  });
});
