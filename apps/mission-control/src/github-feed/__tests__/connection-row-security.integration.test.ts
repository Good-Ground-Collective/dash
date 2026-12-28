import { asc, eq } from 'drizzle-orm';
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
  adaId,
  graceId,
  graceWorkspaceId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { githubPullRequestTable } from '#src/github-feed/repositories/github-records/github-records-table.ts';
import { mentionVerdictTable } from '#src/mentions/repositories/mention-verdicts/mention-verdicts-table.ts';
import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const foundingMentionId = '20000000-0000-4000-8000-000000000001';
const otherMentionId = '20000000-0000-4000-8000-000000000002';
const unjudgedMentionId = '20000000-0000-4000-8000-000000000003';
const refused = {
  cause: {
    message: expect.stringContaining(
      'new row violates row-level security policy',
    ),
  },
};
let store: GithubRecordsDatabase | undefined;
let otherConnectionId = '';

/** A pull request and a mention verdict in the founding workspace, and the same in Grace's. */
class SeededChildren {
  static database() {
    return GithubRecordsDatabase.required(store).database;
  }

  static pullRequest(connectionId: string, nodeId: string) {
    const at = new Date('2026-11-26T12:00:00Z');
    return {
      connectionId,
      nodeId,
      repositoryNodeId: 'R_1',
      number: 1,
      title: nodeId,
      url: 'https://github.com/acme/app/pull/1',
      state: 'open' as const,
      draft: false,
      mergeable: 'unknown' as const,
      headRef: 'feature',
      headSha: 'abc',
      createdAt: at,
      updatedAt: at,
      syncedAt: at,
    };
  }

  static mention(id: string, workspaceId: string, userId: string) {
    return {
      id,
      workspaceId,
      userId,
      provider: 'github',
      externalId: id,
      url: 'https://github.com/acme/app/pull/1',
      kind: 'comment' as const,
      authorHandle: 'octocat',
      authorName: 'Octocat',
      text: 'Can you look?',
      subject: 'A pull request',
      mentionedAt: new Date('2026-11-26T12:00:00Z'),
    };
  }

  static verdict(mentionId: string) {
    return {
      mentionId,
      outcome: 'unclassified' as const,
      fallbackReason: 'failed' as const,
      decidedAt: new Date('2026-11-26T12:00:00Z'),
    };
  }

  static async seed(): Promise<void> {
    const records = GithubRecordsDatabase.required(store);
    await records.reset();
    await records.addGrace();
    otherConnectionId = await records.addGracesConnection({ elsewhere: true });

    const system = SeededChildren.database().system;
    await system
      .insert(githubPullRequestTable)
      .values([
        SeededChildren.pullRequest(ownedId, 'PR_founding'),
        SeededChildren.pullRequest(otherConnectionId, 'PR_other'),
      ]);
    await system
      .insert(mentionTable)
      .values([
        SeededChildren.mention(foundingMentionId, foundingWorkspaceId, adaId),
        SeededChildren.mention(otherMentionId, graceWorkspaceId, graceId),
        SeededChildren.mention(unjudgedMentionId, graceWorkspaceId, graceId),
      ]);
    await system
      .insert(mentionVerdictTable)
      .values([
        SeededChildren.verdict(foundingMentionId),
        SeededChildren.verdict(otherMentionId),
      ]);
  }

  /** Every pull request's title as the owner sees it. */
  static async titles(): Promise<string[]> {
    const rows = await SeededChildren.database()
      .system.select({ title: githubPullRequestTable.title })
      .from(githubPullRequestTable)
      .orderBy(asc(githubPullRequestTable.title));
    return rows.map((row) => row.title);
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_connection_row_security',
    });
  }
});

beforeEach(async () => {
  if (store !== undefined) {
    await SeededChildren.seed();
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('connection child row security', () => {
  it('shows only rows read through the workspace’s connections', async () => {
    const seen = await SeededChildren.database().inWorkspace(
      foundingWorkspaceId,
      (tx) => tx.select().from(githubPullRequestTable),
    );

    expect(seen.map((row) => row.title)).toEqual(['PR_founding']);
  });

  it('changes no row of another workspace’s connection', async () => {
    const changed = await SeededChildren.database().inWorkspace(
      foundingWorkspaceId,
      (tx) =>
        tx
          .update(githubPullRequestTable)
          .set({ title: 'rewritten' })
          .where(eq(githubPullRequestTable.connectionId, otherConnectionId))
          .returning(),
    );

    expect(changed).toEqual([]);
    expect(await SeededChildren.titles()).toEqual(['PR_founding', 'PR_other']);
  });

  it('refuses a row that points at another workspace’s connection', async () => {
    const insert = SeededChildren.database().inWorkspace(
      foundingWorkspaceId,
      (tx) =>
        tx
          .insert(githubPullRequestTable)
          .values(SeededChildren.pullRequest(otherConnectionId, 'PR_planted')),
    );

    await expect(insert).rejects.toMatchObject(refused);
  });

  it('refuses to move a row onto another workspace’s connection', async () => {
    const move = SeededChildren.database().inWorkspace(
      foundingWorkspaceId,
      (tx) =>
        tx
          .update(githubPullRequestTable)
          .set({ connectionId: otherConnectionId }),
    );

    await expect(move).rejects.toMatchObject(refused);
  });
});

describe.skipIf(databaseUrl === null)('mention verdict row security', () => {
  it('shows only verdicts of the workspace’s mentions', async () => {
    const seen = await SeededChildren.database().inWorkspace(
      foundingWorkspaceId,
      (tx) => tx.select().from(mentionVerdictTable),
    );

    expect(seen.map((row) => row.mentionId)).toEqual([foundingMentionId]);
  });

  it('refuses a verdict on another workspace’s mention', async () => {
    const insert = SeededChildren.database().inWorkspace(
      foundingWorkspaceId,
      (tx) =>
        tx
          .insert(mentionVerdictTable)
          .values(SeededChildren.verdict(unjudgedMentionId)),
    );

    await expect(insert).rejects.toMatchObject(refused);
  });
});
