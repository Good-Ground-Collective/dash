import { agentProfileBenchTable } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-benches-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentProfileBenchFixture: RequestScopedFixture = {
  ownedBy: 'agentProfile',
  column: 'agent_profile_id',
  seed: (executor, rows) =>
    executor.insert(agentProfileBenchTable).values({
      agentProfileId: rows.agentProfile,
      benchId: rows.bench,
    }),
};
