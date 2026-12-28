import { randomUUID } from 'node:crypto';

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
  DeploymentBeforeNeedsYouItemWorkspaces,
  itemOwners,
} from '#src/agents/repositories/needs-you-items/__tests__/support/deployment-before-needs-you-item-workspaces.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { SeededConnection } from '#src/connections/__tests__/support/workspaces/seeded-connection.ts';
import {
  adaId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const older = 'e0000000-0000-4000-8000-00000000000b';
const newer = 'e0000000-0000-4000-8000-00000000000a';
const added = '2026-01-01T00:00:00Z';
const later = '2026-02-01T00:00:00Z';

const branches = [
  {
    case: 'the founding workspace, though another is older',
    name: 'dash_test_needs_you_item_workspaces_founding',
    home: foundingWorkspaceId,
    elsewhere: older,
    workspaces: [
      { id: older, createdAt: added },
      { id: foundingWorkspaceId, createdAt: later },
    ],
  },
  {
    case: 'the oldest workspace without the founding one',
    name: 'dash_test_needs_you_item_workspaces_oldest',
    home: older,
    elsewhere: newer,
    workspaces: [
      { id: newer, createdAt: later },
      { id: older, createdAt: added },
    ],
  },
];

describe.skipIf(databaseUrl === null).each(branches)(
  'giving Needs you items a workspace',
  ({ name, home, elsewhere, workspaces, case: chosen }) => {
    let deployment: DeploymentBeforeNeedsYouItemWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeNeedsYouItemWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name,
        workspaces,
      });
      await deployment.addEveryKind({ home, elsewhere });
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it(`keeps every item in the workspace of its source, else one of its owner's, else ${chosen}`, async () => {
      await expect(deployment?.itemWorkspaces()).resolves.toEqual({
        agentWithProfile: elsewhere,
        agentWithSessionOnly: elsewhere,
        agentWithNeither: home,
        stoppedResponding: elsewhere,
        majorBreak: elsewhere,
        jiraDue: elsewhere,
        artifactCard: elsewhere,
        mentionReadElsewhere: elsewhere,
        mentionReadInBoth: home,
        mentionReadWhereNotAMember: elsewhere,
        mentionDeleted: elsewhere,
        mentionDeletedForLoner: home,
        orphanedObjective: home,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'giving Needs you items a workspace in a deployment with none',
  () => {
    let deployment: DeploymentBeforeNeedsYouItemWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeNeedsYouItemWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_needs_you_item_workspaces_none',
        workspaces: [],
      });
      await deployment.addItemsWithoutWorkspace();
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('founds the workspace with every person, the first as its owner, and keeps the items in it', async () => {
      await expect(deployment?.itemWorkspaces()).resolves.toEqual({
        agentWithNeither: foundingWorkspaceId,
        mentionDeleted: foundingWorkspaceId,
      });
      await expect(deployment?.memberships()).resolves.toEqual(
        Object.values(itemOwners).map((userId) => ({
          workspaceId: foundingWorkspaceId,
          userId,
          role: userId === itemOwners.ada ? 'owner' : 'member',
        })),
      );
    });
  },
);

let store: GithubRecordsDatabase | undefined;

const other = 'e0000000-0000-4000-8000-0000000000aa';
const bench = 'e0000000-0000-4000-8000-0000000000bb';

beforeAll(async () => {
  if (databaseUrl === null) return;
  store = await GithubRecordsDatabase.open({
    serverUrl: databaseUrl,
    name: 'dash_test_needs_you_item_workspace_constraints',
  });
});

beforeEach(async () => {
  if (store === undefined) return;
  const { database } = store;
  await database.system.delete(needsYouItemTable);
  await database.system.delete(artifactTable);
  await database.system
    .delete(serviceProfileTable)
    .where(eq(serviceProfileTable.principalId, bench));
  await database.system.delete(userTable).where(eq(userTable.id, bench));
  await store.reset();
  await database.system
    .insert(workspaceTable)
    .values({ id: other, name: 'Another workspace' })
    .onConflictDoNothing();
});

afterAll(async () => {
  await store?.close();
});

const majorBreak = {
  kind: 'major_break',
  ownerUserId: adaId,
  connectionId: ownedId,
  breakRepository: 'acme/app',
  breakWorkflow: 'Deploy',
  breakBranch: 'main',
  breakRunNumber: 1,
  breakRunUrl: 'https://example.com',
} as const;

class SeededArtifact {
  /** Stores an artifact a bench of Ada's published in the founding workspace, and answers its id. */
  static async inFounding(): Promise<string> {
    const { database } = GithubRecordsDatabase.required(store);
    await database.system
      .insert(userTable)
      .values({ id: bench, name: 'Bench', email: 'bench@example.com' });
    await database.system.insert(serviceProfileTable).values({
      principalId: bench,
      ownerUserId: adaId,
      workspaceId: foundingWorkspaceId,
      description: 'A synthetic bench',
    });
    const id = randomUUID();
    await database.system.insert(artifactTable).values({
      id,
      serviceProfileId: bench,
      workspaceId: foundingWorkspaceId,
      sessionId: 'session-1',
      title: 'Mockup',
      kind: 'html',
      latestVersion: 1,
    });
    return id;
  }
}

describe.skipIf(databaseUrl === null)(
  'The workspace of a Needs you item',
  () => {
    it("can't differ from the connection's", async () => {
      const { database } = GithubRecordsDatabase.required(store);

      await expect(
        database.system
          .insert(needsYouItemTable)
          .values({ ...majorBreak, workspaceId: other }),
      ).rejects.toMatchObject({
        cause: { constraint: 'needs_you_item_connection_workspace_fk' },
      });
    });

    it("can't differ from the artifact's", async () => {
      const { database } = GithubRecordsDatabase.required(store);
      const artifactId = await SeededArtifact.inFounding();

      await expect(
        database.system.insert(needsYouItemTable).values({
          kind: 'artifact_to_look_at',
          ownerUserId: adaId,
          artifactId,
          workspaceId: other,
        }),
      ).rejects.toMatchObject({
        cause: { constraint: 'needs_you_item_artifact_workspace_fk' },
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'A deleted workspace and its Needs you items',
  () => {
    it('takes its items with it when it is deleted', async () => {
      const { database } = GithubRecordsDatabase.required(store);
      const connectionId = await SeededConnection.in(database, {
        workspaceId: other,
        provider: 'github',
        kind: 'guest',
        accountExternalId: '7',
        accountLogin: 'elsewhere',
        accountKind: 'user',
        accountUrl: 'https://github.com/elsewhere',
      });
      await database.system.insert(needsYouItemTable).values([
        { ...majorBreak, connectionId, workspaceId: other },
        {
          kind: 'needs_input',
          reportedBy: bench,
          sessionId: 'session-1',
          workspaceId: other,
        },
        {
          kind: 'needs_input',
          reportedBy: bench,
          sessionId: 'session-2',
          workspaceId: foundingWorkspaceId,
        },
      ]);

      await database.system
        .delete(workspaceTable)
        .where(eq(workspaceTable.id, other));

      const left = await database.system.select().from(needsYouItemTable);
      expect(left.map(({ sessionId }) => sessionId)).toEqual(['session-2']);
    });
  },
);
