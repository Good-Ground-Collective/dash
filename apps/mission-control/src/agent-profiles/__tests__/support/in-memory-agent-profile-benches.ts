import { z } from 'zod';

import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import type { AgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import type { AssignedBench } from '#src/agent-profiles/repositories/agent-profile-benches/assigned-bench.ts';
import type { BenchReplacement } from '#src/agent-profiles/repositories/agent-profile-benches/bench-replacement.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';

const inMemoryAgentProfileBenchesPropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

/** Assigned benches held in memory. A removed bench drops out of every profile, as the database's cascade does. */
export class InMemoryAgentProfileBenches implements AgentProfileBenchRepository {
  private readonly profiles: AgentProfileRepository;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly rows = new Map<string, BenchReplacement>();

  constructor(props: z.input<typeof inMemoryAgentProfileBenchesPropsSchema>) {
    const parsed = inMemoryAgentProfileBenchesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.principals = parsed.principals;
  }

  async replace(replacement: BenchReplacement): Promise<void> {
    const { ownerUserId, agentProfileId } = replacement;
    const profile = await this.profiles.get({
      ownerUserId,
      id: agentProfileId,
    });
    if (profile === null) {
      throw new AgentProfileNotFoundError({ agentProfileId });
    }
    for (const benchId of replacement.benchIds) {
      const principal = await this.principals.find({ id: benchId });
      if (
        principal?.ownerUserId !== ownerUserId ||
        principal.benchId === null
      ) {
        throw new BenchNotFoundError({ benchId });
      }
    }
    this.rows.set(agentProfileId, structuredClone(replacement));
  }

  async listFor(props: {
    agentProfileIds: readonly string[];
  }): Promise<Map<string, AssignedBench[]>> {
    const listed = new Map<string, AssignedBench[]>();
    for (const agentProfileId of props.agentProfileIds) {
      const benches = await this.benchesOf(agentProfileId);
      if (benches.length > 0) {
        listed.set(agentProfileId, benches);
      }
    }
    return listed;
  }

  private async benchesOf(agentProfileId: string): Promise<AssignedBench[]> {
    const row = this.rows.get(agentProfileId);
    const benches: AssignedBench[] = [];
    for (const benchId of row?.benchIds ?? []) {
      const principal = await this.principals.find({ id: benchId });
      if (principal !== null && principal.benchId !== null) {
        benches.push({
          benchId,
          benchName: principal.name,
          isDefault: benchId === row?.defaultBenchId,
        });
      }
    }
    return benches.toSorted((a, b) => a.benchName.localeCompare(b.benchName));
  }
}
