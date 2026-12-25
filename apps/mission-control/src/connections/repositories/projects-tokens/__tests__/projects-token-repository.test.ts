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
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { DrizzleProjectsTokenRepository } from '#src/connections/repositories/projects-tokens/projects-token-repository.ts';
import {
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Stored {
  static tokens() {
    return new DrizzleProjectsTokenRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  static async hold(sealedToken: string) {
    await Stored.tokens().save({
      connectionId: ownedId,
      sealedToken,
      lastFour: '6789',
      scopes: ['read:project'],
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_projects_tokens',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleProjectsTokenRepository', () => {
  it('stores a token and finds it again', async () => {
    await Stored.hold('v1.first');

    expect(await Stored.tokens().find({ connectionId: ownedId })).toEqual({
      connectionId: ownedId,
      sealedToken: 'v1.first',
      lastFour: '6789',
      scopes: ['read:project'],
      updatedAt: expect.any(String),
    });
  });

  it('replaces the connection’s earlier token instead of adding another', async () => {
    await Stored.hold('v1.first');
    await Stored.hold('v1.second');

    expect(
      (await Stored.tokens().find({ connectionId: ownedId }))?.sealedToken,
    ).toBe('v1.second');
  });

  it('removes a token once, and says when there was none', async () => {
    await Stored.hold('v1.first');

    expect(await Stored.tokens().remove({ connectionId: ownedId })).toBe(true);
    expect(await Stored.tokens().remove({ connectionId: ownedId })).toBe(false);
    expect(await Stored.tokens().find({ connectionId: ownedId })).toBeNull();
  });

  it('is deleted with its connection', async () => {
    await Stored.hold('v1.first');

    await GithubRecordsDatabase.required(store)
      .database.orm.delete(connectionTable)
      .where(eq(connectionTable.id, ownedId));

    expect(await Stored.tokens().find({ connectionId: ownedId })).toBeNull();
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleConnectionRepository owned connection of a workspace',
  () => {
    const repository = () =>
      new DrizzleConnectionRepository({
        database: GithubRecordsDatabase.required(store).database,
      });

    it('finds the connection only in its workspace', async () => {
      expect(
        await repository().findOwnedBy({
          connectionId: ownedId,
          workspaceId: foundingWorkspaceId,
        }),
      ).toMatchObject({ id: ownedId, account: { login: 'acme' } });
      expect(
        await repository().findOwnedBy({
          connectionId: ownedId,
          workspaceId: crypto.randomUUID(),
        }),
      ).toBeNull();
    });
  },
);
