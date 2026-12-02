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

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const deploy: BrokenWorkflow = {
  repository: 'acme/lps-api',
  workflow: 'Deploy to staging',
  branch: 'main',
  runNumber: 41,
  runUrl: 'https://github.com/acme/lps-api/actions/runs/41',
};
const release: BrokenWorkflow = {
  repository: 'acme/lps-client',
  workflow: 'Deploy to staging',
  branch: 'main',
  runNumber: 7,
  runUrl: 'https://github.com/acme/lps-client/actions/runs/7',
};

/** Ada's reads of one connection, as the GitHub feed makes them. */
class AdaReads {
  static replace(props: {
    broken: BrokenWorkflow[];
    over?: string[];
    connectionId?: string;
  }) {
    return GithubRecordsDatabase.required(store).needsYou.replaceMajorBreaks({
      userId: adaId,
      connectionId: props.connectionId ?? ownedId,
      broken: props.broken,
      isOver: ({ repository }) => props.over?.includes(repository) ?? false,
    });
  }

  static async openRepositories(): Promise<string[]> {
    const open = await GithubRecordsDatabase.required(store).needsYou.listOpen({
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
  await store?.database.orm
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

describe.skipIf(databaseUrl === null)('Major break visibility', () => {
  it('lists an item only to the person it was raised for', async () => {
    await AdaReads.replace({ broken: [deploy] });

    const { needsYou } = GithubRecordsDatabase.required(store);

    expect(await needsYou.listOpen({ userId: graceId })).toEqual([]);
  });
});
