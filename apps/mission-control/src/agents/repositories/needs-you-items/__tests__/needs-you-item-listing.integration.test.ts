import { randomUUID } from 'node:crypto';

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

import { RetiredWorkspaceItems } from '#src/agents/repositories/needs-you-items/__tests__/support/retired-workspace-items.ts';
import { DrizzleNeedsYouItemMentions } from '#src/agents/repositories/needs-you-items/needs-you-item-mentions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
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
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const other = 'e0000000-0000-4000-8000-0000000000cc';
const bench = 'e0000000-0000-4000-8000-0000000000dd';
const sides = [
  { here: 'the founding workspace', viewing: foundingWorkspaceId },
  { here: 'another workspace', viewing: other },
];
const epoch = new Date(0);
const mention = {
  provider: 'github',
  externalId: 'IC_1',
  author: 'grace-example',
  excerpt: 'Could you look?',
  url: 'https://github.com/acme/app/issues/1',
  subject: 'acme/app#1',
  urgency: 3,
};

/** The items a test put in one workspace, one of each kind a member is listed. */
interface Seeded {
  agent: string;
  majorBreak: string;
  card: string;
}

const seeded = new Map<string, Seeded>();

/** How many items of the retired kinds each workspace holds, so that a count taken across both matches neither. */
const retiredIn = new Map([
  [foundingWorkspaceId, { lostAgents: 1, jiraDue: 2 }],
  [other, { lostAgents: 2, jiraDue: 3 }],
]);

class WorkspaceItems {
  static async seed(workspaceId: string): Promise<Seeded> {
    return {
      agent: await WorkspaceItems.askAgent(workspaceId),
      majorBreak: await WorkspaceItems.breakBuild(workspaceId),
      card: await WorkspaceItems.openCard(workspaceId),
    };
  }

  static in(workspaceId: string): Seeded {
    const found = seeded.get(workspaceId);
    if (found === undefined) {
      throw new TypeError('Nothing was seeded there');
    }
    return found;
  }

  static async listed(workspaceId: string): Promise<string[]> {
    const { needsYou } = GithubRecordsDatabase.required(store);
    const items = await needsYou.listOpen({ userId: adaId, workspaceId });
    return items.map(({ id }) => id).toSorted();
  }

  private static async askAgent(workspaceId: string): Promise<string> {
    const { needsYou } = GithubRecordsDatabase.required(store);
    const agent = await needsYou.open({
      workspaceId,
      reportedBy: bench,
      sessionId: workspaceId,
      agentId: null,
      question: { text: 'Which database?' },
      kind: 'needs_input',
    });
    return agent?.id ?? '';
  }

  private static async breakBuild(workspaceId: string): Promise<string> {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    const connectionId =
      workspaceId === foundingWorkspaceId
        ? ownedId
        : await SeededConnection.in(database, {
            workspaceId,
            provider: 'github',
            kind: 'guest',
            accountExternalId: '7',
            accountLogin: 'elsewhere',
            accountKind: 'user',
            accountUrl: 'https://github.com/elsewhere',
          });
    const { opened } = await needsYou.replaceMajorBreaks({
      workspaceId,
      userId: adaId,
      connectionId,
      broken: [
        {
          repository: 'acme/app',
          workflow: 'Deploy',
          branch: 'main',
          runNumber: 1,
          runUrl: 'https://github.com/acme/app/actions/runs/1',
          ranAt: new Date(),
        },
      ],
      isOver: () => false,
      idleBefore: epoch,
    });
    return opened[0]?.id ?? '';
  }

  private static async openCard(workspaceId: string): Promise<string> {
    const { database } = GithubRecordsDatabase.required(store);
    const artifactId = randomUUID();
    await database.orm.insert(artifactTable).values({
      id: artifactId,
      serviceProfileId: bench,
      workspaceId,
      sessionId: workspaceId,
      title: 'Mockup',
      kind: 'html',
      latestVersion: 1,
    });
    await database.orm.insert(artifactVersionTable).values({
      id: randomUUID(),
      artifactId,
      version: 1,
      title: 'Mockup',
      kind: 'html',
      audience: 'owner',
      widths: ['compact'],
      variants: [],
      status: 'accepted',
    });
    const [card] = await database.orm
      .insert(needsYouItemTable)
      .values({
        workspaceId,
        kind: 'artifact_to_look_at',
        ownerUserId: adaId,
        artifactId,
      })
      .returning({ id: needsYouItemTable.id });
    return card?.id ?? '';
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_workspaces',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) return;
  const { orm } = store.database;
  await orm.delete(needsYouItemTable);
  await orm.delete(artifactTable);
  await orm
    .delete(serviceProfileTable)
    .where(eq(serviceProfileTable.principalId, bench));
  await orm.delete(userTable).where(eq(userTable.id, bench));
  await orm.delete(workspaceTable).where(eq(workspaceTable.id, other));
  await store.reset();
  await orm
    .insert(workspaceTable)
    .values({ id: other, name: 'Another workspace' });
  await orm
    .insert(userTable)
    .values({ id: bench, name: 'Bench', email: 'bench@example.com' });
  await orm.insert(serviceProfileTable).values({
    principalId: bench,
    ownerUserId: adaId,
    workspaceId: foundingWorkspaceId,
    description: 'A synthetic bench',
  });
  for (const workspaceId of [foundingWorkspaceId, other]) {
    seeded.set(workspaceId, await WorkspaceItems.seed(workspaceId));
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null).each(sides)(
  'Needs you items read from $here',
  ({ viewing }) => {
    const hidden = viewing === other ? foundingWorkspaceId : other;

    it('lists its own agent item, major break and artifact card, and none of the other', async () => {
      await expect(WorkspaceItems.listed(viewing)).resolves.toEqual(
        Object.values(WorkspaceItems.in(viewing)).toSorted(),
      );
    });

    it('finds no agent item of the other workspace to dismiss', async () => {
      const { needsYou } = GithubRecordsDatabase.required(store);
      const { agent } = WorkspaceItems.in(hidden);

      await expect(
        needsYou.findAgentItem({ id: agent, workspaceId: viewing }),
      ).resolves.toBeNull();
      await expect(
        needsYou.findAgentItem({ id: agent, workspaceId: hidden }),
      ).resolves.toMatchObject({ id: agent });
    });

    it('dismisses no artifact card of the other workspace', async () => {
      const { needsYou } = GithubRecordsDatabase.required(store);
      const { card } = WorkspaceItems.in(hidden);

      await expect(
        needsYou.dismissArtifactCard({
          id: card,
          userId: adaId,
          workspaceId: viewing,
        }),
      ).resolves.toEqual({ outcome: 'notFound' });
      await expect(WorkspaceItems.listed(hidden)).resolves.toContain(card);
    });
  },
);

describe.skipIf(databaseUrl === null).each(sides)(
  'Needs you counts and mentions read from $here',
  ({ viewing }) => {
    const hidden = viewing === other ? foundingWorkspaceId : other;

    it('counts only its own agent questions and retired items for diagnostics', async () => {
      const { database, needsYou } = GithubRecordsDatabase.required(store);
      for (const [workspaceId, counts] of retiredIn) {
        await RetiredWorkspaceItems.seed({
          database,
          workspaceId,
          counts,
          ownerUserId: adaId,
          reportedBy: bench,
          majorBreakId: WorkspaceItems.in(workspaceId).majorBreak,
        });
      }

      const questions = await needsYou.agentQuestionsSince({
        workspaceId: viewing,
        since: epoch,
      });
      const retired = await needsYou.retiredSince({
        userId: adaId,
        workspaceId: viewing,
        since: epoch,
      });

      expect(questions).toHaveLength(1);
      expect(retired).toEqual(retiredIn.get(viewing));
    });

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

      await expect(WorkspaceItems.listed(viewing)).resolves.toHaveLength(3);
      await expect(WorkspaceItems.listed(hidden)).resolves.toHaveLength(4);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'A personal Needs you item of someone who left its workspace',
  () => {
    it('stays, to be listed again if they come back', async () => {
      const { database } = GithubRecordsDatabase.required(store);
      const membership = { workspaceId: other, userId: adaId };
      await database.orm
        .insert(workspaceMemberTable)
        .values({ ...membership, role: 'member' });

      await database.orm
        .delete(workspaceMemberTable)
        .where(
          and(
            eq(workspaceMemberTable.workspaceId, other),
            eq(workspaceMemberTable.userId, adaId),
          ),
        );

      await expect(WorkspaceItems.listed(other)).resolves.toEqual(
        Object.values(WorkspaceItems.in(other)).toSorted(),
      );
    });
  },
);
