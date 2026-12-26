import { describe, expect, it } from 'vitest';

import {
  fixedNow,
  GithubFeedFixtures,
  graceWorkspaceId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import { InMemoryGithubConnectionWorkspaces } from '#src/github-feed/repositories/connection-workspaces/__tests__/support/in-memory-github-connection-workspaces.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('InMemoryGithubConnectionWorkspaces', () => {
  it('says a workspace holds a pull request of its suspended connection, and no other workspace does', async () => {
    const records = new InMemoryGithubRecords().add(
      GithubFeedFixtures.target({ suspended: true }),
    );
    await records.replace({
      connectionId: ownedId,
      viewerLogin: 'ada',
      records: ActivityRecords.from({
        activity: GithubFeedFixtures.activity(),
        viewerLogin: 'ada',
      }),
      releaseReads: [],
      truncated: false,
      syncedAt: fixedNow,
    });
    const connections = new InMemoryGithubConnectionWorkspaces({ records });
    const holds = (workspaceId: string, nodeId: string) =>
      connections.holdsPullRequest({ workspaceId, nodeId });

    await expect(holds(foundingWorkspaceId, 'PR_1')).resolves.toBe(true);
    await expect(holds(graceWorkspaceId, 'PR_1')).resolves.toBe(false);
    await expect(holds(foundingWorkspaceId, 'PR_unread')).resolves.toBe(false);
  });
});
