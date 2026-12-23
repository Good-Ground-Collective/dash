import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { AgentProfileBenchRoutes } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-bench-routes.ts';
import { AgentProfileRoutes } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-routes.ts';
import { AgentTokenLoanRoutes } from '#src/agent-profiles/exposures/agent-token-loan-routes/agent-token-loan-routes.ts';
import { ClaudeTokenRoutes } from '#src/agent-profiles/exposures/claude-token-routes/claude-token-routes.ts';
import {
  type AgentProfileBenchRepository,
  DrizzleAgentProfileBenchRepository,
} from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import {
  type AgentProfileRepository,
  DrizzleAgentProfileRepository,
} from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import {
  type ClaudeTokenLoanRepository,
  DrizzleClaudeTokenLoanRepository,
} from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import {
  type ClaudeTokenRepository,
  DrizzleClaudeTokenRepository,
} from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import { LiveAgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';
import { StoredAgentTokenLoans } from '#src/agent-profiles/services/agent-token-loans/agent-token-loans.ts';
import { LiveClaudeTokenUpdates } from '#src/agent-profiles/services/claude-token-updates/claude-token-updates.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import { StoredOwnedAgentProfiles } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profiles.ts';
import { StoredOwnedClaudeTokens } from '#src/agent-profiles/services/owned-claude-tokens/owned-claude-tokens.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { AgentSecretCiphers } from '#src/connections/services/agent-secret-ciphers/agent-secret-ciphers.ts';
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
  tokens: z.custom<ClaudeTokenRepository>(),
  loans: z.custom<ClaudeTokenLoanRepository>(),
  claudeTokenCipher: z.custom<TokenCipher>().nullable(),
});

/**
 * The agents a person has set up: `GET` and `POST /api/agent-profiles`, `GET` and `PATCH /api/agent-profiles/:id`,
 * `PUT /api/agent-profiles/:id/benches` and `POST /api/agent-profiles/:id/archive` and `/unarchive`, each for
 * the signed-in owner alone. Every change announces `agent-profiles.updated` to the owner.
 *
 * It also holds the owner's Claude tokens (`GET` and `POST /api/claude-tokens`, `PATCH` and `DELETE /api/claude-tokens/:id`,
 * `PUT /api/claude-tokens/:id/value`) and which of their agents each is lent to
 * (`PUT /api/agent-profiles/:id/claude-tokens`). Those changes announce `claude-tokens.updated`.
 */
export class AgentProfilesModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof agentProfilesModulePropsSchema>) {
    const props = agentProfilesModulePropsSchema.parse(input);
    const profiles = new StoredOwnedAgentProfiles({
      profiles: props.profiles,
      assignments: props.assignments,
      principals: props.principals,
      updates: new LiveAgentProfileUpdates({ liveEvents: props.liveEvents }),
    });
    const routes = [
      new AgentProfileRoutes({ identity: props.identity, profiles }),
      new AgentProfileBenchRoutes({ identity: props.identity, profiles }),
      ...AgentProfilesModule.claudeTokenRoutes(props),
    ];
    this.plugin = async (app) => {
      for (const route of routes) {
        route.register(app);
      }
    };
  }

  /** Wires the module from what the composition root already holds. Profiles, tokens and loans are stored in `database`, benches are read from their service accounts, and tokens are sealed with the Claude token cipher. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'identity'>;
    liveEvents: LiveEvents;
    servicePrincipals: Pick<ServicePrincipalRepository, 'listOwnedBy'>;
    ciphers: Pick<AgentSecretCiphers, 'claudeTokens'>;
  }): AgentProfilesModule {
    return new AgentProfilesModule({
      profiles: new DrizzleAgentProfileRepository({ database: props.database }),
      assignments: new DrizzleAgentProfileBenchRepository({
        database: props.database,
      }),
      principals: props.servicePrincipals,
      identity: props.auth.identity,
      liveEvents: props.liveEvents,
      tokens: new DrizzleClaudeTokenRepository({ database: props.database }),
      loans: new DrizzleClaudeTokenLoanRepository({
        database: props.database,
      }),
      claudeTokenCipher: props.ciphers.claudeTokens,
    });
  }

  private static claudeTokenRoutes(
    props: z.output<typeof agentProfilesModulePropsSchema>,
  ) {
    const vault = new SealedClaudeTokenVault({
      tokens: props.tokens,
      cipher: props.claudeTokenCipher,
    });
    const updates = new LiveClaudeTokenUpdates({
      liveEvents: props.liveEvents,
    });
    const tokens = new StoredOwnedClaudeTokens({
      vault,
      tokens: props.tokens,
      loans: props.loans,
      updates,
    });
    const loans = new StoredAgentTokenLoans({
      vault,
      loans: props.loans,
      updates,
    });
    return [
      new ClaudeTokenRoutes({ identity: props.identity, tokens }),
      new AgentTokenLoanRoutes({ identity: props.identity, loans }),
    ];
  }
}
