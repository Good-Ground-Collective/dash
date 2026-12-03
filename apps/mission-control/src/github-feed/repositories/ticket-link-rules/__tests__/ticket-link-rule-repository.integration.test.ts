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
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzleTicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';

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
  const orm = store.database.orm;
  await orm.delete(userTable).where(eq(userTable.id, graceId));
  await orm
    .insert(userTable)
    .values({ id: graceId, name: 'Grace', email: 'grace@example.com' });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleTicketLinkRuleRepository', () => {
  it('lists a connection’s rules oldest first and no other connection’s', async () => {
    const rules = Repositories.current();
    await rules.add({ connectionId: ownedId, ...jira });
    await rules.add({ connectionId: ownedId, ...linear });
    await rules.add({ connectionId: guestId, ...jira });

    const listed = await rules.listFor({ connectionId: ownedId });

    expect(listed.map(({ prefix }) => prefix)).toEqual(['ABC-', 'LIN-']);
    expect(listed[0]).toEqual({ id: expect.any(String), ...jira });
  });

  it('refuses a second rule for a prefix the connection has, but not another connection’s', async () => {
    const rules = Repositories.current();
    await rules.add({ connectionId: ownedId, ...jira });

    const again = await rules.add({
      connectionId: ownedId,
      prefix: 'ABC-',
      urlTemplate: 'https://other.example.com/<num>',
    });
    const elsewhere = await rules.add({ connectionId: guestId, ...jira });

    expect(again).toBeNull();
    expect(elsewhere).not.toBeNull();
    expect(await rules.listFor({ connectionId: ownedId })).toHaveLength(1);
  });

  it('removes a rule only from the connection it belongs to', async () => {
    const rules = Repositories.current();
    const added = await rules.add({ connectionId: ownedId, ...jira });
    const ruleId = added?.id ?? '';

    const fromOther = await rules.remove({ connectionId: guestId, ruleId });
    const fromOwner = await rules.remove({ connectionId: ownedId, ruleId });
    const again = await rules.remove({ connectionId: ownedId, ruleId });

    expect([fromOther, fromOwner, again]).toEqual([false, true, false]);
    expect(await rules.listFor({ connectionId: ownedId })).toEqual([]);
  });

  it('says a connection was made by the person who made it, owned or guest', async () => {
    const rules = Repositories.current();

    expect(await rules.madeBy({ connectionId: ownedId, userId: adaId })).toBe(
      true,
    );
    expect(await rules.madeBy({ connectionId: guestId, userId: adaId })).toBe(
      true,
    );
    expect(await rules.madeBy({ connectionId: ownedId, userId: graceId })).toBe(
      false,
    );
  });

  it('drops the rules with their connection', async () => {
    const rules = Repositories.current();
    await rules.add({ connectionId: guestId, ...jira });

    await GithubRecordsDatabase.required(store)
      .database.orm.delete(connectionTable)
      .where(eq(connectionTable.id, guestId));

    expect(await rules.listFor({ connectionId: guestId })).toEqual([]);
  });
});
