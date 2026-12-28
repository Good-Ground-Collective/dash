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
import {
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import type { BrokenWorkflow } from '#src/github-feed/contracts/major-break.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const deploy: BrokenWorkflow = {
  repository: 'acme/lps-api',
  workflow: 'Deploy to staging',
  branch: 'main',
  runNumber: 41,
  runUrl: 'https://github.com/acme/lps-api/actions/runs/41',
  ranAt: new Date(),
};
const release: BrokenWorkflow = {
  repository: 'acme/lps-client',
  workflow: 'Deploy to staging',
  branch: 'main',
  runNumber: 7,
  runUrl: 'https://github.com/acme/lps-client/actions/runs/7',
  ranAt: new Date(),
};

/** Ada's reads of one connection, as the GitHub feed makes them. */
class AdaReads {
  static replace(props: {
    broken: BrokenWorkflow[];
    over?: string[];
    connectionId?: string;
    idleBefore?: Date;
  }) {
    return GithubRecordsDatabase.required(store).needsYou.replaceMajorBreaks({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      connectionId: props.connectionId ?? ownedId,
      broken: props.broken,
      isOver: ({ repository }) => props.over?.includes(repository) ?? false,
      idleBefore: props.idleBefore ?? new Date(0),
    });
  }

  static async openRepositories(): Promise<string[]> {
    const open = await GithubRecordsDatabase.required(store).needsYou.listOpen({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
    });
    return open.flatMap((item) =>
      item.kind === 'major_break' ? [item.workflow.repository] : [],
    );
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_major_breaks',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.database.system
    .insert(userTable)
    .values({ id: graceId, name: 'Grace', email: 'grace@example.com' })
    .onConflictDoNothing();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('Major break opening', () => {
  it('opens an item naming the repository, workflow and failing run', async () => {
    const { opened } = await AdaReads.replace({ broken: [deploy] });

    expect(opened).toMatchObject([
      {
        kind: 'major_break',
        workflow: {
          repository: 'acme/lps-api',
          name: 'Deploy to staging',
          branch: 'main',
          runNumber: 41,
          runUrl: 'https://github.com/acme/lps-api/actions/runs/41',
        },
        resolvedAt: null,
      },
    ]);
  });

  it('adds nothing when the same workflow fails again while its item is open', async () => {
    const first = await AdaReads.replace({ broken: [deploy] });

    const again = await AdaReads.replace({
      broken: [{ ...deploy, runNumber: 42 }],
    });

    expect(again).toEqual({ opened: [], resolved: [] });
    expect(await AdaReads.openRepositories()).toEqual(['acme/lps-api']);
    expect(first.opened[0]?.workflow.runNumber).toBe(41);
  });

  it('opens one item per repository for workflows of the same name', async () => {
    await AdaReads.replace({ broken: [deploy, release] });

    expect((await AdaReads.openRepositories()).toSorted()).toEqual([
      'acme/lps-api',
      'acme/lps-client',
    ]);
  });
});

describe.skipIf(databaseUrl === null)('Major break resolving', () => {
  it('resolves an item once its workflow is over, and keeps the rest', async () => {
    await AdaReads.replace({ broken: [deploy, release] });

    const next = await AdaReads.replace({
      broken: [],
      over: ['acme/lps-api'],
    });

    expect(next.resolved).toMatchObject([
      {
        workflow: { repository: 'acme/lps-api' },
        resolvedAt: expect.any(String),
      },
    ]);
    expect(await AdaReads.openRepositories()).toEqual(['acme/lps-client']);
  });

  it('keeps an item open while the workflow is not over', async () => {
    await AdaReads.replace({ broken: [deploy] });

    const next = await AdaReads.replace({ broken: [] });

    expect(next.resolved).toEqual([]);
    expect(await AdaReads.openRepositories()).toEqual(['acme/lps-api']);
  });

  it('opens a new item when the workflow breaks again after passing', async () => {
    await AdaReads.replace({ broken: [deploy] });
    await AdaReads.replace({ broken: [], over: ['acme/lps-api'] });

    const back = await AdaReads.replace({
      broken: [{ ...deploy, runNumber: 50 }],
    });

    expect(back.opened).toMatchObject([{ workflow: { runNumber: 50 } }]);
  });

  it('never resolves another connection’s items', async () => {
    await AdaReads.replace({ broken: [deploy] });

    await AdaReads.replace({
      connectionId: guestId,
      broken: [],
      over: ['acme/lps-api'],
    });

    expect(await AdaReads.openRepositories()).toEqual(['acme/lps-api']);
  });
});

describe.skipIf(databaseUrl === null)('Major break idleness', () => {
  const sevenDaysAgo = (): Date => new Date(Date.now() - 7 * 86_400_000);
  const nextWeek = (): Date => new Date(Date.now() + 86_400_000);

  it('resolves an item whose workflow has not run since the idle cutoff', async () => {
    await AdaReads.replace({ broken: [deploy] });

    const next = await AdaReads.replace({
      broken: [],
      idleBefore: nextWeek(),
    });

    expect(next.resolved).toMatchObject([
      { workflow: { repository: 'acme/lps-api' } },
    ]);
    expect(await AdaReads.openRepositories()).toEqual([]);
  });

  it('keeps an item whose workflow ran since the idle cutoff', async () => {
    await AdaReads.replace({ broken: [deploy] });

    const next = await AdaReads.replace({
      broken: [{ ...deploy, runNumber: 42 }],
      idleBefore: sevenDaysAgo(),
    });

    expect(next).toEqual({ opened: [], resolved: [] });
    expect(await AdaReads.openRepositories()).toEqual(['acme/lps-api']);
  });

  it('keeps an old item open while the read shows a recent failing run of its workflow', async () => {
    await AdaReads.replace({ broken: [deploy] });

    const next = await AdaReads.replace({
      broken: [{ ...deploy, ranAt: nextWeek() }],
      idleBefore: new Date(Date.now() + 60_000),
    });

    expect(next.resolved).toEqual([]);
    expect(await AdaReads.openRepositories()).toEqual(['acme/lps-api']);
  });

  it('opens nothing for a failing run older than the idle cutoff', async () => {
    const next = await AdaReads.replace({
      broken: [{ ...deploy, ranAt: new Date(Date.now() - 8 * 86_400_000) }],
      idleBefore: sevenDaysAgo(),
    });

    expect(next.opened).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('Major break last failing run', () => {
  it('keeps an item open at day 9 when its last failing run was at day 5 and the read shows none', async () => {
    const day = 86_400_000;
    const opened = Date.now();
    await AdaReads.replace({ broken: [deploy] });
    await AdaReads.replace({
      broken: [{ ...deploy, runNumber: 42, ranAt: new Date(opened + 5 * day) }],
      idleBefore: new Date(opened - 2 * day),
    });

    const next = await AdaReads.replace({
      broken: [],
      idleBefore: new Date(opened + 2 * day),
    });

    expect(next.resolved).toEqual([]);
    expect(await AdaReads.openRepositories()).toEqual(['acme/lps-api']);
  });

  it('resolves an item once 7 days pass with no failing run at all', async () => {
    const day = 86_400_000;
    const opened = Date.now();
    await AdaReads.replace({ broken: [deploy] });
    await AdaReads.replace({
      broken: [{ ...deploy, runNumber: 42, ranAt: new Date(opened + 5 * day) }],
      idleBefore: new Date(opened - 2 * day),
    });

    const next = await AdaReads.replace({
      broken: [],
      idleBefore: new Date(opened + 6 * day),
    });

    expect(next.resolved).toMatchObject([
      { workflow: { repository: 'acme/lps-api' } },
    ]);
    expect(await AdaReads.openRepositories()).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('Major break visibility', () => {
  it('lists an item only to the person it was raised for', async () => {
    await AdaReads.replace({ broken: [deploy] });

    const { needsYou } = GithubRecordsDatabase.required(store);

    expect(
      await needsYou.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: graceId,
      }),
    ).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)('Major break open listing', () => {
  it('answers one person’s open breaks of one connection, newest first, without resolved ones or others’', async () => {
    const lint: BrokenWorkflow = { ...deploy, workflow: 'Lint', runNumber: 3 };
    const docs: BrokenWorkflow = { ...deploy, workflow: 'Docs', runNumber: 4 };
    const { needsYou } = GithubRecordsDatabase.required(store);
    await AdaReads.replace({ broken: [deploy] });
    await AdaReads.replace({ broken: [lint] });
    await AdaReads.replace({ broken: [docs] });
    await AdaReads.replace({ broken: [release], connectionId: guestId });
    await needsYou.replaceMajorBreaks({
      workspaceId: foundingWorkspaceId,
      userId: graceId,
      connectionId: ownedId,
      broken: [{ ...release, workflow: 'Grace only' }],
      isOver: () => false,
      idleBefore: new Date(0),
    });
    await needsYou.replaceMajorBreaks({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      connectionId: ownedId,
      broken: [],
      isOver: ({ workflow }) => workflow === 'Lint',
      idleBefore: new Date(0),
    });

    const opened = await needsYou.openMajorBreaks({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      connectionId: ownedId,
    });

    expect(opened.map(({ workflow }) => workflow.name)).toEqual([
      'Docs',
      'Deploy to staging',
    ]);
  });
});
