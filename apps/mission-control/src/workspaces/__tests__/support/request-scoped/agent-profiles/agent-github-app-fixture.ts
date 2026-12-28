import { agentGithubAppTable } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-apps-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentGithubAppFixture: RequestScopedFixture = {
  ownedBy: 'agentProfile',
  column: 'agent_profile_id',
  seed: (executor, rows) =>
    executor.insert(agentGithubAppTable).values({
      agentProfileId: rows.agentProfile,
      appId: '1',
      slug: 'scout',
      installationId: '1',
      sealedPrivateKey: 'sealed',
      botLogin: 'scout[bot]',
      checkedAt: new Date(),
      updatedAt: new Date(),
    }),
};
