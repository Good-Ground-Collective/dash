import type { AssignedBench } from '#src/agent-profiles/repositories/agent-profile-benches/assigned-bench.ts';
import type { AgentProfile } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { HeldAgentGithubApp } from '#src/agent-profiles/services/agent-app-key-vault/held-agent-github-app.ts';

/** An agent profile together with the benches it may run on and the GitHub App it acts as. */
export type WorkspaceAgentProfile = AgentProfile & {
  benches: AssignedBench[];
  githubApp: HeldAgentGithubApp | null;
};
