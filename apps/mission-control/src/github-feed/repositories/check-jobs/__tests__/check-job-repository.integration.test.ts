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
import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  graceId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzleCheckJobRepository } from '#src/github-feed/repositories/check-jobs/check-job-repository.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Jobs {
  static repository(): DrizzleCheckJobRepository {
    return new DrizzleCheckJobRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_check_jobs',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) {
    return;
  }
  await store.reset();
  await store.writer.replace({
    connectionId: ownedId,
    viewerLogin: 'ada',
    records: ActivityRecords.from({
      reviewBotLogin: 'ggc-flight-rules-review',
      activity: GithubFeedFixtures.activity(),
      viewerLogin: 'ada',
    }),
    releaseReads: [],
    truncated: false,
    syncedAt: fixedNow,
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleCheckJobRepository', () => {
  it('finds the repository and installation of a job on a default branch', async () => {
    await expect(
      Jobs.repository().checkJobFor({ connectedBy: adaId, jobId: 11 }),
    ).resolves.toEqual({
      connectionId: ownedId,
      installationId: '42',
      repository: 'acme/app',
    });
  });

  it('finds the repository of a job on one of her pull requests', async () => {
    await expect(
      Jobs.repository().checkJobFor({ connectedBy: adaId, jobId: 12 }),
    ).resolves.toMatchObject({ repository: 'acme/app' });
  });

  it('finds nothing for a person who made no connection that read the job', async () => {
    await expect(
      Jobs.repository().checkJobFor({ connectedBy: graceId, jobId: 11 }),
    ).resolves.toBeNull();
  });

  it('finds nothing for a job no stored check names', async () => {
    await expect(
      Jobs.repository().checkJobFor({ connectedBy: adaId, jobId: 999 }),
    ).resolves.toBeNull();
  });

  it('finds nothing through a suspended installation', async () => {
    await GithubRecordsDatabase.required(store)
      .database.orm.update(connectionTable)
      .set({ suspended: true })
      .where(eq(connectionTable.id, ownedId));

    await expect(
      Jobs.repository().checkJobFor({ connectedBy: adaId, jobId: 11 }),
    ).resolves.toBeNull();
  });
});
