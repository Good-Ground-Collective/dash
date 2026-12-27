import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { RevokedCredentialRuns } from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
import type { GithubAppMinting } from '#src/agent-profiles/contracts/github-app-minting.ts';
import { AgentGithubAppRoutes } from '#src/agent-profiles/exposures/agent-github-app-routes/agent-github-app-routes.ts';
import { AgentProfileBenchRoutes } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-bench-routes.ts';
import { AgentProfileRoutes } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-routes.ts';
import { AgentTokenLoanRoutes } from '#src/agent-profiles/exposures/agent-token-loan-routes/agent-token-loan-routes.ts';
import { ClaudeTokenRoutes } from '#src/agent-profiles/exposures/claude-token-routes/claude-token-routes.ts';
import {
  type AgentRunCredentialIssuer,
  StoredAgentRunCredentialIssuer,
} from '#src/agent-profiles/services/agent-run-credential-issuer/agent-run-credential-issuer.ts';
import {
  type ClaudeTokenRunReports,
  StoredClaudeTokenRunReports,
} from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import {
  type RunClaudeTokens,
  CheckedRunClaudeTokens,
} from '#src/agent-profiles/services/run-claude-tokens/run-claude-tokens.ts';
import {
  type ClaudeTokenSelection,
  RankedClaudeTokenSelection,
} from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import {
  type LentClaudeTokenRepository,
  DrizzleLentClaudeTokenRepository,
} from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';
import {
  type OwnedClaudeTokenRepository,
  DrizzleOwnedClaudeTokenRepository,
} from '#src/agent-profiles/repositories/owned-claude-tokens/owned-claude-token-repository.ts';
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
import {
  type ClaudeTokenLoanRepository,
  DrizzleClaudeTokenLoanRepository,
} from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import {
  type ClaudeTokenRepository,
  DrizzleClaudeTokenRepository,
} from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import { SealedAgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import {
  type AgentGithubGrants,
  VaultedAgentGithubGrants,
} from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';
import { VerifiedAgentGithubApps } from '#src/agent-profiles/services/agent-github-apps/agent-github-apps.ts';
import {
  type AgentInstallationTokens,
  CachedAgentInstallationTokens,
} from '#src/agent-profiles/services/agent-installation-tokens/agent-installation-tokens.ts';
import {
  type AgentProfileLookup,
  RepositoryAgentProfileLookup,
} from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import { LiveAgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';
import { StoredAgentTokenLoans } from '#src/agent-profiles/services/agent-token-loans/agent-token-loans.ts';
import {
  type ClaudeTokenLabels,
  StoredClaudeTokenLabels,
} from '#src/agent-profiles/services/claude-token-labels/claude-token-labels.ts';
import { LiveClaudeTokenUpdates } from '#src/agent-profiles/services/claude-token-updates/claude-token-updates.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import { StoredWorkspaceAgentProfiles } from '#src/agent-profiles/services/workspace-agent-profiles/workspace-agent-profiles.ts';
import { StoredOwnedClaudeTokens } from '#src/agent-profiles/services/owned-claude-tokens/owned-claude-tokens.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { AgentSecretCiphers } from '#src/connections/services/agent-secret-ciphers/agent-secret-ciphers.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const agentProfilesModulePropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  assignments: z.custom<AgentProfileBenchRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  authorization: z.custom<Pick<WorkspaceAuthorization, 'require'>>(),
  liveEvents: z.custom<LiveEvents>(),
  tokens: z.custom<ClaudeTokenRepository>(),
  loans: z.custom<ClaudeTokenLoanRepository>(),
  lent: z.custom<LentClaudeTokenRepository>(),
  owned: z.custom<OwnedClaudeTokenRepository>(),
  claudeTokenCipher: z.custom<TokenCipher>().nullable(),
  githubApps: z.custom<AgentGithubAppRepository>(),
  appKeys: z
    .custom<TokenCipher>()
    .nullable()
    .describe('Seals App keys. Null turns agent identities off.'),
  minting: z.custom<GithubAppMinting>(),
  revokedRuns: z.custom<() => RevokedCredentialRuns>(),
});

/**
 * A workspace's agents: `GET` and `POST /api/agent-profiles`, `GET` and `PATCH /api/agent-profiles/:id`,
 * `PUT /api/agent-profiles/:id/benches`, `PUT` and `DELETE /api/agent-profiles/:id/github-app` and `POST /api/agent-profiles/:id/archive` and `/unarchive`, each for
 * any member of the active workspace, though the GitHub App needs `connections:manage`. Every change announces `agent-profiles.updated` to the workspace.
 *
 * It also holds a person's own Claude tokens (`GET` and `POST /api/claude-tokens`, `PATCH` and `DELETE /api/claude-tokens/:id`,
 * `PUT /api/claude-tokens/:id/value`) and which agents of their workspaces each is lent to
 * (`PUT /api/agent-profiles/:id/claude-tokens`). A token read back names only the agents of the active workspace. Those changes announce `claude-tokens.updated`.
 */
export class AgentProfilesModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;
  /** Not served over HTTP here: a run reaches its agent's tokens through this. */
  readonly installationTokens: AgentInstallationTokens;
  /** Not served over HTTP here: whether a mission's agent can push is read through this. */
  readonly githubGrants: AgentGithubGrants;
  /** Not served over HTTP here: tasks read the agent they run as through this. */
  readonly lookup: AgentProfileLookup;
  /** Not served over HTTP here: a claim picks its run's Claude token through this. */
  readonly tokenSelection: ClaudeTokenSelection;
  /** Not served over HTTP here: runs report on the token they draw on through this. */
  readonly tokenRunReports: ClaudeTokenRunReports;
  /** Not served over HTTP here: a run with no agent opens its starter's Claude token through this. */
  readonly runClaudeTokens: RunClaudeTokens;
  /** Not served over HTTP here: a mission chat names its reader's Claude token through this. */
  readonly claudeTokenLabels: ClaudeTokenLabels;
  /**
   * Not served over HTTP here: a run's secrets, persona and plugins, which tasks release to the
   * bench that holds it.
   */
  readonly runCredentialIssuer: AgentRunCredentialIssuer;

  constructor(input: z.input<typeof agentProfilesModulePropsSchema>) {
    const props = agentProfilesModulePropsSchema.parse(input);
    const vault = AgentProfilesModule.appKeyVault(props);
    this.installationTokens = new CachedAgentInstallationTokens({
      vault,
      apps: props.githubApps,
      minting: props.minting,
    });
    this.githubGrants = new VaultedAgentGithubGrants({
      vault,
      minting: props.minting,
    });
    this.lookup = new RepositoryAgentProfileLookup({
      profiles: props.profiles,
      assignments: props.assignments,
    });
    this.claudeTokenLabels = new StoredClaudeTokenLabels({
      tokens: props.tokens,
    });
    const claudeTokens = new SealedClaudeTokenVault({
      tokens: props.tokens,
      cipher: props.claudeTokenCipher,
    });
    const claudeTokenUpdates = new LiveClaudeTokenUpdates(props);
    this.tokenSelection = new RankedClaudeTokenSelection({
      lent: props.lent,
      owned: props.owned,
      vault: claudeTokens,
    });
    this.tokenRunReports = new StoredClaudeTokenRunReports({
      tokens: props.tokens,
      updates: claudeTokenUpdates,
    });
    this.runClaudeTokens = new CheckedRunClaudeTokens({
      ...props,
      claudeTokens,
      tokenRunReports: this.tokenRunReports,
    });
    this.runCredentialIssuer = new StoredAgentRunCredentialIssuer({
      profiles: props.profiles,
      githubApps: props.githubApps,
      installationTokens: this.installationTokens,
      claudeTokens: this.runClaudeTokens,
      loans: this.tokenSelection,
    });
    const routes = [
      ...AgentProfilesModule.profileRoutes({ ...props, appKeyVault: vault }),
      ...AgentProfilesModule.claudeTokenRoutes({
        ...props,
        vault: claudeTokens,
        updates: claudeTokenUpdates,
      }),
    ];
    this.plugin = async (app) => {
      for (const route of routes) {
        route.register(app);
      }
    };
  }

  /** What tasks take from this module to claim a run, hear its reports and arm its bench. */
  get taskRunServices() {
    const { tokenSelection, tokenRunReports } = this;
    const { runCredentialIssuer, runClaudeTokens } = this;
    return {
      tokenSelection,
      tokenRunReports,
      runCredentialIssuer,
      runClaudeTokens,
    };
  }

  /** Wires the module from what the composition root already holds. Profiles, their GitHub Apps, Claude tokens and loans are stored in `database`, benches are read from their service accounts, and App keys and Claude tokens are sealed with the agent secret ciphers. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'identity'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    authorization: Pick<WorkspaceAuthorization, 'require'>;
    liveEvents: LiveEvents;
    servicePrincipals: Pick<ServicePrincipalRepository, 'listInWorkspace'>;
    ciphers: Pick<AgentSecretCiphers, 'appKeys' | 'claudeTokens'>;
    minting: GithubAppMinting;
    revokedRuns: () => RevokedCredentialRuns;
  }): AgentProfilesModule {
    return new AgentProfilesModule({
      profiles: new DrizzleAgentProfileRepository({ database: props.database }),
      assignments: new DrizzleAgentProfileBenchRepository({
        database: props.database,
      }),
      principals: props.servicePrincipals,
      identity: props.auth.identity,
      workspaces: props.workspaces,
      authorization: props.authorization,
      liveEvents: props.liveEvents,
      tokens: new DrizzleClaudeTokenRepository({ database: props.database }),
      loans: new DrizzleClaudeTokenLoanRepository({
        database: props.database,
      }),
      lent: new DrizzleLentClaudeTokenRepository({ database: props.database }),
      owned: new DrizzleOwnedClaudeTokenRepository({
        database: props.database,
      }),
      claudeTokenCipher: props.ciphers.claudeTokens,
      githubApps: new DrizzleAgentGithubAppRepository({
        database: props.database,
      }),
      appKeys: props.ciphers.appKeys,
      minting: props.minting,
      revokedRuns: props.revokedRuns,
    });
  }

  private static appKeyVault(
    props: z.output<typeof agentProfilesModulePropsSchema>,
  ): SealedAgentAppKeyVault | null {
    return props.appKeys === null
      ? null
      : new SealedAgentAppKeyVault({
          keys: props.githubApps,
          cipher: props.appKeys,
        });
  }

  private static profileRoutes(
    props: z.output<typeof agentProfilesModulePropsSchema> & {
      appKeyVault: SealedAgentAppKeyVault | null;
    },
  ) {
    const profiles = new StoredWorkspaceAgentProfiles({
      githubApps: new VerifiedAgentGithubApps({
        vault: props.appKeyVault,
        minting: props.minting,
      }),
      profiles: props.profiles,
      assignments: props.assignments,
      principals: props.principals,
      revokedRuns: props.revokedRuns,
      updates: new LiveAgentProfileUpdates({ liveEvents: props.liveEvents }),
    });
    return [
      new AgentProfileRoutes({
        identity: props.identity,
        workspaces: props.workspaces,
        profiles,
      }),
      new AgentProfileBenchRoutes({
        identity: props.identity,
        workspaces: props.workspaces,
        profiles,
      }),
      new AgentGithubAppRoutes({
        identity: props.identity,
        workspaces: props.workspaces,
        authorization: props.authorization,
        profiles,
      }),
    ];
  }

  private static claudeTokenRoutes(
    props: z.output<typeof agentProfilesModulePropsSchema> & {
      vault: SealedClaudeTokenVault;
      updates: LiveClaudeTokenUpdates;
    },
  ) {
    const { vault, updates } = props;
    const stored = {
      vault,
      loans: props.loans,
      updates,
      revokedRuns: props.revokedRuns,
    };
    const tokens = new StoredOwnedClaudeTokens(stored);
    const loans = new StoredAgentTokenLoans(stored);
    return [
      new ClaudeTokenRoutes({
        identity: props.identity,
        workspaces: props.workspaces,
        tokens,
      }),
      new AgentTokenLoanRoutes({
        identity: props.identity,
        workspaces: props.workspaces,
        loans,
      }),
    ];
  }
}
