import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';
import { needsYouItemDismissalTable } from '#src/agents/repositories/needs-you-item-dismissals/needs-you-item-dismissal-table.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const reportedBy = '00000000-0000-4000-8000-0000000000f1';

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_dismissals',
    });
  }
});

beforeEach(async () => {
  await store?.database.system
    .delete(userTable)
    .where(eq(userTable.id, reportedBy));
  await store?.reset();
  await store?.database.system.delete(needsYouItemTable);
  await store?.database.system
    .insert(userTable)
    .values({ id: reportedBy, name: 'Agent', email: 'agent@example.com' });
  if (store !== undefined) {
    await SeededFoundingWorkspace.in(store.database);
  }
  await store?.database.system.insert(serviceProfileTable).values({
    principalId: reportedBy,
    ownerUserId: adaId,
    workspaceId: foundingWorkspaceId,
    agentName: 'agent-f1',
    description: 'The agent',
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('Needs you items dismissed', () => {
  it('leaves out a request the person dismissed and lists it to everyone else', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    const [row] = await database.system
      .insert(needsYouItemTable)
      .values({
        workspaceId: foundingWorkspaceId,
        kind: 'needs_input',
        reportedBy,
        sessionId: 'asking',
      })
      .returning();

    const fresh = await needsYou.dismissFor({
      workspaceId: foundingWorkspaceId,
      id: row?.id ?? '',
      userIds: [adaId],
    });
    const again = await needsYou.dismissFor({
      workspaceId: foundingWorkspaceId,
      id: row?.id ?? '',
      userIds: [adaId],
    });

    expect([fresh, again]).toEqual(['recorded', 'already']);
    expect(
      await needsYou.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: adaId,
      }),
    ).toEqual([]);
    expect(
      await needsYou.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: graceId,
      }),
    ).toMatchObject([{ id: row?.id, resolvedAt: null }]);
  });
});

describe.skipIf(databaseUrl === null)('A dismissed request asked again', () => {
  it('lists a dismissed request to its owner while an open mailbox question is linked to it, and not once that question closed', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    const [row] = await database.system
      .insert(needsYouItemTable)
      .values({
        workspaceId: foundingWorkspaceId,
        kind: 'needs_input',
        reportedBy,
        sessionId: 'asking',
      })
      .returning();
    const dismissed = await needsYou.dismissFor({
      workspaceId: foundingWorkspaceId,
      id: row?.id ?? '',
      userIds: [adaId],
    });
    const questionId = randomUUID();
    await database.system.insert(agentQuestionTable).values({
      id: questionId,
      reportedBy,
      sessionId: 'asking',
      needsYouItemId: row?.id ?? null,
      message: AgentQuestionFixtures.message(questionId),
    });

    expect(dismissed).toBe('recorded');
    expect(
      await needsYou.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: adaId,
      }),
    ).toMatchObject([{ id: row?.id, asks: [{ questionId }] }]);

    await database.system
      .update(agentQuestionTable)
      .set({ status: 'withdrawn', closedAt: new Date() })
      .where(eq(agentQuestionTable.id, questionId));

    expect(
      await needsYou.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: adaId,
      }),
    ).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('Needs you item dismissal asked', () => {
  it('records nothing and answers asked while a mailbox question is open and linked to the item, and records once it closed', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    const [row] = await database.system
      .insert(needsYouItemTable)
      .values({
        workspaceId: foundingWorkspaceId,
        kind: 'needs_input',
        reportedBy,
        sessionId: 'asking',
      })
      .returning();
    const id = row?.id ?? '';
    const questionId = randomUUID();
    await database.system.insert(agentQuestionTable).values({
      id: questionId,
      reportedBy,
      sessionId: 'asking',
      needsYouItemId: id,
      message: AgentQuestionFixtures.message(questionId),
    });

    const asked = await needsYou.dismissFor({
      workspaceId: foundingWorkspaceId,
      id,
      userIds: [adaId],
    });
    const rows = await database.system
      .select()
      .from(needsYouItemDismissalTable)
      .where(eq(needsYouItemDismissalTable.itemId, id));
    await database.system
      .update(agentQuestionTable)
      .set({ status: 'withdrawn', closedAt: new Date() })
      .where(eq(agentQuestionTable.id, questionId));
    const closed = await needsYou.dismissFor({
      workspaceId: foundingWorkspaceId,
      id,
      userIds: [adaId],
    });

    expect([asked, rows, closed]).toEqual(['asked', [], 'recorded']);
  });
});

describe.skipIf(databaseUrl === null)(
  'Needs you dismissed requests superseded',
  () => {
    const asked = { text: 'Allow rm -rf?', options: [{ label: 'Yes' }] };
    const target = { reportedBy, sessionId: 'asking', agentId: null };

    async function dismissedItem(): Promise<string> {
      const { database, needsYou } = GithubRecordsDatabase.required(store);
      const [row] = await database.system
        .insert(needsYouItemTable)
        .values({
          workspaceId: foundingWorkspaceId,
          kind: 'needs_input',
          reportedBy,
          sessionId: 'asking',
          question: asked,
        })
        .returning();
      await needsYou.dismissFor({
        workspaceId: foundingWorkspaceId,
        id: row?.id ?? '',
        userIds: [adaId],
      });
      return row?.id ?? '';
    }

    it('resolves the dismissed request as answered when a different question follows, so a new one can open', async () => {
      const { needsYou } = GithubRecordsDatabase.required(store);
      const id = await dismissedItem();

      const resolved = await needsYou.resolveDismissed({
        transaction: GithubRecordsDatabase.required(store).database.system,
        ...target,
        question: { text: 'Allow git push?' },
        userId: adaId,
      });
      const opened = await needsYou.open({
        workspaceId: foundingWorkspaceId,
        ...target,
        question: { text: 'Allow git push?' },
        kind: 'needs_input',
      });

      expect(resolved).toMatchObject([{ id }]);
      expect(opened).toMatchObject({ question: { text: 'Allow git push?' } });
    });

    it('leaves the request dismissed when the same question repeats, whatever order its keys come in', async () => {
      const { needsYou } = GithubRecordsDatabase.required(store);
      await dismissedItem();

      const resolved = await needsYou.resolveDismissed({
        transaction: GithubRecordsDatabase.required(store).database.system,
        ...target,
        question: { options: [{ label: 'Yes' }], text: asked.text },
        userId: adaId,
      });

      expect(resolved).toEqual([]);
      expect(
        await needsYou.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: adaId,
        }),
      ).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Needs you dismissed requests held by a question',
  () => {
    it('leaves a request that is not dismissed by this person, or that an open question holds, open', async () => {
      const { database, needsYou } = GithubRecordsDatabase.required(store);
      const [row] = await database.system
        .insert(needsYouItemTable)
        .values({
          workspaceId: foundingWorkspaceId,
          kind: 'needs_input',
          reportedBy,
          sessionId: 'asking',
          question: { text: 'Allow rm -rf?' },
        })
        .returning();
      const id = row?.id ?? '';
      await needsYou.dismissFor({
        workspaceId: foundingWorkspaceId,
        id,
        userIds: [adaId],
      });
      const questionId = randomUUID();
      await database.system.insert(agentQuestionTable).values({
        id: questionId,
        reportedBy,
        sessionId: 'asking',
        needsYouItemId: id,
        message: AgentQuestionFixtures.message(questionId),
      });
      const different = {
        reportedBy,
        sessionId: 'asking',
        agentId: null,
        question: { text: 'Allow git push?' },
      };

      const byAnother = await needsYou.resolveDismissed({
        transaction: GithubRecordsDatabase.required(store).database.system,
        ...different,
        userId: graceId,
      });
      const held = await needsYou.resolveDismissed({
        transaction: GithubRecordsDatabase.required(store).database.system,
        ...different,
        userId: adaId,
      });

      expect([byAnother, held]).toEqual([[], []]);
    });
  },
);
