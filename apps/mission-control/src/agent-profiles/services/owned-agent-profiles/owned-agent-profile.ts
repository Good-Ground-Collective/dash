import type { AssignedBench } from '#src/agent-profiles/repositories/agent-profile-benches/assigned-bench.ts';
import type { AgentProfile } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';

/** An agent profile together with the benches it may run on. */
export type OwnedAgentProfile = AgentProfile & { benches: AssignedBench[] };
