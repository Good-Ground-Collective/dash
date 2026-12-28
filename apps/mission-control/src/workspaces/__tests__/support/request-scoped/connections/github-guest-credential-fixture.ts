import { connectionGithubGuestCredentialTable } from '#src/connections/repositories/github-guests/github-guests-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const githubGuestCredentialFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(connectionGithubGuestCredentialTable).values({
      connectionId: rows.connection,
      workspaceId: rows.workspace,
      connectedBy: rows.bench,
      organization: 'team',
      viewerLogin: 'ada',
      sealedToken: 'sealed',
      lastFour: 'abcd',
    }),
};
