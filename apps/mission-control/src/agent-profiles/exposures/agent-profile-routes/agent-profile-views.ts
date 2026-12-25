import type { AgentProfileView } from '#src/agent-profiles/contracts/agent-profiles.ts';
import type { WorkspaceAgentProfile } from '#src/agent-profiles/services/workspace-agent-profiles/workspace-agent-profile.ts';

/** An agent profile as its routes answer it. */
export class AgentProfileViews {
  static of(profile: WorkspaceAgentProfile): AgentProfileView {
    return {
      id: profile.id,
      name: profile.name,
      persona: profile.persona,
      personaEnabled: profile.personaEnabled,
      plugins: profile.plugins,
      benches: profile.benches,
      githubApp: AgentProfileViews.githubApp(profile.githubApp),
      archivedAt: profile.archivedAt?.toISOString() ?? null,
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    };
  }

  private static githubApp(
    app: WorkspaceAgentProfile['githubApp'],
  ): AgentProfileView['githubApp'] {
    if (app === null) {
      return null;
    }
    return {
      appId: app.appId,
      slug: app.slug,
      installationId: app.installationId,
      botLogin: app.botLogin,
      checkedAt: app.checkedAt.toISOString(),
      broken:
        app.broken === null
          ? null
          : { at: app.broken.at.toISOString(), reason: app.broken.reason },
    };
  }
}
