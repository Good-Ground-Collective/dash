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

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzleTicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const jira = {
  prefix: 'ABC-',
  urlTemplate: 'https://example.atlassian.net/browse/ABC-<num>',
};
const linear = {
  prefix: 'LIN-',
  urlTemplate: 'https://linear.example.com/issue/LIN-<num>',
};

const owned = { workspaceId: foundingWorkspaceId, connectionId: ownedId };
const guest = { workspaceId: foundingWorkspaceId, connectionId: guestId };

class Repositories {
  static current(): DrizzleTicketLinkRuleRepository {
    return new DrizzleTicketLinkRuleRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_ticket_link_rules',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) {
    return;
  }
  await store.reset();
  const system = store.database.system;
  await system.delete(userTable).where(eq(userTable.id, graceId));
  await system
    .insert(userTable)
    .values({ id: graceId, name: 'Grace', email: 'grace@example.com' });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleTicketLinkRuleRepository', () => {
  it('lists a connection’s rules oldest first and no other connection’s', async () => {
    const rules = Repositories.current();
    await rules.add({
      ...owned,
      ...linear,
    });
    await rules.add({
      ...owned,
      ...jira,
    });
    await rules.add({
      ...guest,
      ...jira,
    });

    const listed = await rules.listFor({
      ...owned,
    });

    expect(listed.map(({ prefix }) => prefix)).toEqual(['LIN-', 'ABC-']);
    expect(listed[0]).toEqual({ id: expect.any(String), ...linear });
  });

  it('refuses a second rule for a prefix the connection has in any letter case, but not another connection’s', async () => {
    const rules = Repositories.current();
    await rules.add({
      ...owned,
      ...jira,
    });

    const again = await rules.add({
      ...owned,
      prefix: 'ABC-',
      urlTemplate: 'https://other.example.com/<num>',
    });
    const lowercased = await rules.add({
      ...owned,
      prefix: 'abc-',
      urlTemplate: 'https://other.example.com/<num>',
    });
    const elsewhere = await rules.add({
      ...guest,
      ...jira,
    });

    expect(again).toBeNull();
    expect(lowercased).toBeNull();
    expect(elsewhere).not.toBeNull();
    expect(
      await rules.listFor({
        ...owned,
      }),
    ).toHaveLength(1);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleTicketLinkRuleRepository removing',
  () => {
    it('removes a rule only from the connection it belongs to', async () => {
      const rules = Repositories.current();
      const added = await rules.add({
        ...owned,
        ...jira,
      });
      const ruleId = added?.id ?? '';

      const fromOther = await rules.remove({
        ...guest,
        ruleId,
      });
      const fromOwner = await rules.remove({
        ...owned,
        ruleId,
      });
      const again = await rules.remove({
        ...owned,
        ruleId,
      });

      expect([fromOther, fromOwner, again]).toEqual([false, true, false]);
      expect(
        await rules.listFor({
          ...owned,
        }),
      ).toEqual([]);
    });

    it('drops the rules with their connection', async () => {
      const rules = Repositories.current();
      await rules.add({
        ...guest,
        ...jira,
      });

      await GithubRecordsDatabase.required(store)
        .database.system.delete(connectionTable)
        .where(eq(connectionTable.id, guestId));

      expect(
        await rules.listFor({
          ...guest,
        }),
      ).toEqual([]);
    });
  },
);
