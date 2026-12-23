import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { GithubAppMinting } from '#src/agent-profiles/contracts/github-app-minting.ts';
import { AgentGithubAppRoutes } from '#src/agent-profiles/exposures/agent-github-app-routes/agent-github-app-routes.ts';
import { AgentProfileBenchRoutes } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-bench-routes.ts';
import { AgentProfileRoutes } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-routes.ts';
import {
  type AgentGithubAppRepository,
  DrizzleAgentGithubAppRepository,
} from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';
import {
  type AgentProfileBenchRepository,
  DrizzleAgentProfileBenchRepository,
} from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import {
  type AgentProfileRepository,
  DrizzleAgentProfileRepository,
} from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { SealedAgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import { VerifiedAgentGithubApps } from '#src/agent-profiles/services/agent-github-apps/agent-github-apps.ts';
import {
  type AgentInstallationTokens,
  CachedAgentInstallationTokens,
} from '#src/agent-profiles/services/agent-installation-tokens/agent-installation-tokens.ts';
import { LiveAgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';
import { StoredOwnedAgentProfiles } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profiles.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const agentProfilesModulePropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  assignments: z.custom<AgentProfileBenchRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listOwnedBy'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  liveEvents: z.custom<LiveEvents>(),
  githubApps: z.custom<AgentGithubAppRepository>(),
  appKeys: z
    .custom<TokenCipher>()
    .nullable()
    .describe('Seals App keys. Null turns agent identities off.'),
  minting: z.custom<GithubAppMinting>(),
});

/**
 * The agents a person has set up: `GET` and `POST /api/agent-profiles`, `GET` and `PATCH /api/agent-profiles/:id`,
 * `PUT /api/agent-profiles/:id/benches`, `PUT` and `DELETE /api/agent-profiles/:id/github-app` and `POST /api/agent-profiles/:id/archive` and `/unarchive`, each for
 * the signed-in owner alone. Every change announces `agent-profiles.updated` to the owner.
 */
export class AgentProfilesModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;
  /** Not served over HTTP here: a run reaches its agent's tokens through this. */
  readonly installationTokens: AgentInstallationTokens;

  constructor(input: z.input<typeof agentProfilesModulePropsSchema>) {
    const props = agentProfilesModulePropsSchema.parse(input);
    const vault =
      props.appKeys === null
        ? null
        : new SealedAgentAppKeyVault({
            keys: props.githubApps,
            cipher: props.appKeys,
          });
    this.installationTokens = new CachedAgentInstallationTokens({
      vault,
      apps: props.githubApps,
      minting: props.minting,
    });
    const profiles = new StoredOwnedAgentProfiles({
      githubApps: new VerifiedAgentGithubApps({
        vault,
        minting: props.minting,
      }),
      profiles: props.profiles,
      assignments: props.assignments,
      principals: props.principals,
      updates: new LiveAgentProfileUpdates({ liveEvents: props.liveEvents }),
    });
    const routes = [
      new AgentProfileRoutes({ identity: props.identity, profiles }),
      new AgentProfileBenchRoutes({ identity: props.identity, profiles }),
      new AgentGithubAppRoutes({ identity: props.identity, profiles }),
    ];
    this.plugin = async (app) => {
      for (const route of routes) {
        route.register(app);
      }
    };
  }

  /** Wires the module from what the composition root already holds. Profiles and their GitHub Apps are stored in `database`, and benches are read from their service accounts. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'identity'>;
    liveEvents: LiveEvents;
    servicePrincipals: Pick<ServicePrincipalRepository, 'listOwnedBy'>;
    appKeys: TokenCipher | null;
    minting: GithubAppMinting;
  }): AgentProfilesModule {
    return new AgentProfilesModule({
      profiles: new DrizzleAgentProfileRepository({ database: props.database }),
      assignments: new DrizzleAgentProfileBenchRepository({
        database: props.database,
      }),
      principals: props.servicePrincipals,
      identity: props.auth.identity,
      liveEvents: props.liveEvents,
      githubApps: new DrizzleAgentGithubAppRepository({
        database: props.database,
      }),
      appKeys: props.appKeys,
      minting: props.minting,
    });
  }
}
