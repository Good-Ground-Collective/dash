import { connectionGithubProjectFollowTable } from '#src/connections/repositories/github-project-follows/github-project-follows-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const githubProjectFollowFixture: RequestScopedFixture = {
  ownedBy: 'connection',
  seed: (executor, rows) =>
    executor.insert(connectionGithubProjectFollowTable).values({
      connectionId: rows.connection,
      projectId: 'PVT_1',
      number: 1,
      title: 'Roadmap',
      owner: 'team',
    }),
};
