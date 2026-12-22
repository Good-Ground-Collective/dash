import type { AgentProfileView } from '#src/agent-profiles/contracts/agent-profiles.ts';
import type { OwnedAgentProfile } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profiles.ts';

/** An agent profile as its routes answer it. */
export class AgentProfileViews {
  static of(profile: OwnedAgentProfile): AgentProfileView {
    return {
      id: profile.id,
      name: profile.name,
      persona: profile.persona,
      personaEnabled: profile.personaEnabled,
      plugins: profile.plugins,
      benches: profile.benches,
      archivedAt: profile.archivedAt?.toISOString() ?? null,
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    };
  }
}
