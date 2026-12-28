import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzlePullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_pull_details_departed',
    });
    await store.reset();
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzlePullDetailsRepository', () => {
  it('passes over the guest connection of someone not in the workspace, when asked to', async () => {
    const { database, writer } = GithubRecordsDatabase.required(store);
    await writer.replace({
      workspaceId: foundingWorkspaceId,
      connectionId: guestId,
      viewerLogin: 'ada',
      records: ActivityRecords.from({
        activity: GithubFeedFixtures.activity(),
        viewerLogin: 'ada',
      }),
      releaseReads: [],
      truncated: false,
      syncedAt: fixedNow,
    });
    const repository = new DrizzlePullDetailsRepository({ database });
    const reading = {
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      nodeId: 'PR_1',
      skipsDepartedGuests: true,
    };

    await expect(repository.pullRequestFor(reading)).resolves.toBeNull();
    await database.system.insert(workspaceMemberTable).values({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      role: 'member',
    });
    await expect(repository.pullRequestFor(reading)).resolves.toMatchObject({
      connectionId: guestId,
    });
  });
});
