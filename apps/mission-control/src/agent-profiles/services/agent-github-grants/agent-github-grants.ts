import { z } from 'zod';

import type {
  GithubAppInstallationGrant,
  GithubAppMinting,
} from '#src/agent-profiles/contracts/github-app-minting.ts';
import type { AgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';

const vaultedAgentGithubGrantsPropsSchema = z.object({
  vault: z.custom<AgentAppKeyVault>().nullable(),
  minting: z.custom<GithubAppMinting>(),
});

/**
 * What an agent's GitHub identity can do now. A broken one can do nothing until it is connected
 * again.
 */
export type AgentGithubGrant =
  | { state: 'not_connected' }
  | { state: 'broken'; reason: string }
  | ({ state: 'connected' } & Pick<
      GithubAppInstallationGrant,
      'permissions' | 'repositories'
    >);

export interface AgentGithubGrants {
  /** Asks GitHub and changes nothing. Rejects when GitHub could not be asked or refuses the App. */
  of(props: { agentProfileId: string }): Promise<AgentGithubGrant>;
}

/**
 * Reads the grant with the App key the vault holds. While agent identities are turned off, no agent
 * has one.
 */
export class VaultedAgentGithubGrants implements AgentGithubGrants {
  private readonly vault: AgentAppKeyVault | null;
  private readonly minting: GithubAppMinting;

  constructor(props: z.input<typeof vaultedAgentGithubGrantsPropsSchema>) {
    const parsed = vaultedAgentGithubGrantsPropsSchema.parse(props);
    this.vault = parsed.vault;
    this.minting = parsed.minting;
  }

  async of(props: { agentProfileId: string }): Promise<AgentGithubGrant> {
    const app = (await this.vault?.describe(props)) ?? null;
    if (this.vault === null || app === null) {
      return { state: 'not_connected' };
    }
    if (app.broken !== null) {
      return { state: 'broken', reason: app.broken.reason };
    }

    const privateKey = await this.vault.open(props);
    if (privateKey === null) {
      return { state: 'broken', reason: 'Its private key no longer opens.' };
    }
    const grant = await this.minting.grantOf({
      appId: app.appId,
      slug: app.slug,
      installationId: app.installationId,
      privateKey,
    });
    if (grant === null) {
      return { state: 'broken', reason: 'The installation is gone.' };
    }
    if (grant.suspended) {
      return { state: 'broken', reason: 'The installation is suspended.' };
    }
    return {
      state: 'connected',
      permissions: grant.permissions,
      repositories: grant.repositories,
    };
  }
}
