import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import {
  adaId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const reportedBy = '00000000-0000-4000-8000-0000000000f1';
const lostCount = 130;
const asAda = { workspaceId: foundingWorkspaceId, userId: adaId };

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_listing',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.database.system.delete(needsYouItemTable);
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('Open Needs you items listed', () => {
  it('still lists a major break when more than 100 newer lost agents are open', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    await needsYou.replaceMajorBreaks({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      connectionId: ownedId,
      broken: [
        {
          repository: 'acme/app',
          workflow: 'Deploy to staging',
          branch: 'main',
          runNumber: 3,
          runUrl: 'https://github.com/acme/app/actions/runs/3',
          ranAt: new Date(),
        },
      ],
      isOver: () => false,
      idleBefore: new Date(0),
    });
    const later = Date.now() + 60_000;
    await database.system.insert(needsYouItemTable).values(
      Array.from({ length: lostCount }, (_, index) => ({
        workspaceId: foundingWorkspaceId,
        kind: 'stopped_responding' as const,
        reportedBy,
        sessionId: `lost-${String(index)}`,
        openedAt: new Date(later + index * 1000),
      })),
    );

    const open = await needsYou.listOpen(asAda);

    expect(open.filter(({ kind }) => kind === 'major_break')).toHaveLength(1);
  });

  it('lists no objective or Jira item, even one that is still open', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    await database.system.insert(needsYouItemTable).values({
      workspaceId: foundingWorkspaceId,
      kind: 'orphaned_objective',
      ownerUserId: adaId,
      nodeId: 'node-1',
    });

    expect(await needsYou.listOpen(asAda)).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('Open Needs you items ordered', () => {
  it('lists items of both kinds opened in the same instant by descending id', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    const openedAt = new Date();
    const kinds = ['needs_input', 'stopped_responding'] as const;
    const inserted = Array.from({ length: 12 }, (_, index) => ({
      workspaceId: foundingWorkspaceId,
      kind: kinds[index % kinds.length] ?? 'needs_input',
      reportedBy,
      sessionId: `same-instant-${String(index)}`,
      openedAt,
    }));
    await database.system.insert(needsYouItemTable).values(inserted);

    const ids = (await needsYou.listOpen(asAda)).map(({ id }) => id);

    expect(ids).toHaveLength(inserted.length);
    expect(ids).toEqual(ids.toSorted((a, b) => b.localeCompare(a)));
    expect(new Set(ids).size).toBe(inserted.length);
  });
});
