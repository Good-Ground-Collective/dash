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
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { WorkspaceCases } from '#src/workspaces/__tests__/support/workspace-cases.ts';
import { workspacePeople } from '#src/workspaces/__tests__/support/workspace-people.ts';
import { WorkspacesDatabase } from '#src/workspaces/__tests__/support/workspaces-database.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

describe('workspaces in memory', () => {
  let workspaces = new InMemoryWorkspaces();
  beforeEach(() => {
    workspaces = new InMemoryWorkspaces();
  });
  WorkspaceCases.define(() => workspaces);
});

const databaseUrl = inject('databaseUrl');
describe.skipIf(databaseUrl === null)('workspaces in Postgres', () => {
  let store: WorkspacesDatabase | undefined;
  const opened = (): WorkspacesDatabase => {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return store;
  };
  beforeAll(async () => {
    if (databaseUrl !== null) {
      store = await WorkspacesDatabase.open({
        serverUrl: databaseUrl,
        name: 'dash_test_workspaces',
      });
    }
  });
  beforeEach(async () => {
    await store?.reset();
  });
  afterAll(async () => {
    await store?.close();
  });
  WorkspaceCases.define(() => opened().workspaces);

  it('creates no workspace when its owner is nobody', async () => {
    const { database, workspaces } = opened();

    await expect(
      workspaces.create({ name: 'Orphan', ownerUserId: crypto.randomUUID() }),
    ).rejects.toThrow();

    expect(await database.system.select().from(workspaceTable)).toEqual([]);
  });

  it('drops memberships with their person or their workspace', async () => {
    const { database, workspaces } = opened();
    const { ada, grace } = workspacePeople;
    const { id } = await workspaces.create({ name: 'One', ownerUserId: ada });
    await workspaces.addMember({
      workspaceId: id,
      userId: grace,
      role: 'member',
    });

    await database.system.delete(userTable).where(eq(userTable.id, grace));
    expect(
      await database.system.select().from(workspaceMemberTable),
    ).toHaveLength(1);

    await database.system
      .delete(workspaceTable)
      .where(eq(workspaceTable.id, id));
    expect(await database.system.select().from(workspaceMemberTable)).toEqual(
      [],
    );
  });
});
