import { z } from 'zod';

import type {
  GithubAppMinter,
  GithubAppMinting,
} from '#src/agent-profiles/contracts/github-app-minting.ts';
import {
  AgentGithubAppNotConnectedError,
  AgentGithubAppRefusedError,
  AgentIdentityUnavailableError,
} from '#src/agent-profiles/errors.ts';
import type {
  AgentGithubAppKey,
  AgentGithubAppRepository,
} from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';
import type { AgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import type { HeldAgentGithubApp } from '#src/agent-profiles/services/agent-app-key-vault/held-agent-github-app.ts';

const cachedAgentInstallationTokensPropsSchema = z.object({
  vault: z.custom<AgentAppKeyVault>().nullable(),
  apps: z.custom<Pick<AgentGithubAppRepository, 'markBroken'>>(),
  minting: z.custom<GithubAppMinting>(),
});

/**
 * The answers with which GitHub refuses the App itself, as opposed to failing to answer. A 403
 * counts only when it says the installation is suspended: GitHub also answers 403 to a rate limit,
 * which passes on its own.
 */
const refusalSchema = z.union([
  z
    .object({ status: z.literal(401) })
    .transform(
      () => 'GitHub answered 401: it no longer accepts the App’s private key.',
    ),
  z
    .object({ status: z.literal(404) })
    .transform(() => 'GitHub answered 404: the installation is gone.'),
  z
    .object({
      status: z.literal(403),
      message: z.string().regex(/installation has been suspended/iu),
    })
    .transform(() => 'GitHub answered 403: the installation is suspended.'),
]);

/**
 * The least lifetime a token is handed out with. It is longer than the lead at which a bench asks for
 * a run's next token, so that the bench's first ask is answered with a new one.
 */
const minimumLifetimeMs = 15 * 60 * 1000;

const unopenableKeyReason =
  'Mission Control can no longer open the App’s private key. Connect the App again.';

export interface AgentInstallationToken {
  token: string;
  expiresAt: string;
  slug: string;
  botLogin: string;
}

/** Installation tokens that let a run act on GitHub as its agent. */
export interface AgentInstallationTokens {
  /**
   * Throws `AgentIdentityUnavailableError` while agent identities are turned off, `AgentGithubAppNotConnectedError` without a usable App,
   * and `AgentGithubAppRefusedError` when GitHub refuses it. A refusal, or a key that no longer opens, also marks the identity broken.
   */
  mint(props: AgentGithubAppKey): Promise<AgentInstallationToken>;
}

/**
 * Keeps one minter per profile, so GitHub is asked for a new token only near expiry. The minter is
 * dropped when the profile's App, key or installation changes, or its token has too little lifetime left.
 */
export class CachedAgentInstallationTokens implements AgentInstallationTokens {
  private readonly vault: AgentAppKeyVault | null;
  private readonly apps: Pick<AgentGithubAppRepository, 'markBroken'>;
  private readonly minting: GithubAppMinting;
  private readonly minters = new Map<
    string,
    { fingerprint: string; minter: GithubAppMinter }
  >();

  constructor(props: z.input<typeof cachedAgentInstallationTokensPropsSchema>) {
    const parsed = cachedAgentInstallationTokensPropsSchema.parse(props);
    this.vault = parsed.vault;
    this.apps = parsed.apps;
    this.minting = parsed.minting;
  }

  async mint(props: AgentGithubAppKey): Promise<AgentInstallationToken> {
    if (this.vault === null) {
      throw new AgentIdentityUnavailableError();
    }
    const app = await this.vault.describe(props);
    if (app === null) {
      this.minters.delete(props.agentProfileId);
      throw new AgentGithubAppNotConnectedError(props);
    }

    const held = { ...props, app, vault: this.vault };
    const minter = await this.minterFor(held);
    try {
      let minted = await minter.mint();
      if (Date.parse(minted.expiresAt) - Date.now() < minimumLifetimeMs) {
        this.minters.delete(props.agentProfileId);
        minted = await (await this.minterFor(held)).mint();
      }
      const { token, expiresAt } = minted;
      return { token, expiresAt, slug: app.slug, botLogin: app.botLogin };
    } catch (error) {
      const refusal = refusalSchema.safeParse(error);
      if (!refusal.success) {
        throw error;
      }
      this.minters.delete(props.agentProfileId);
      await this.apps.markBroken({
        workspaceId: props.workspaceId,
        agentProfileId: props.agentProfileId,
        updatedAt: app.updatedAt,
        reason: refusal.data,
      });
      throw new AgentGithubAppRefusedError({
        agentProfileId: props.agentProfileId,
        reason: refusal.data,
      });
    }
  }

  private async minterFor(props: {
    workspaceId: string;
    agentProfileId: string;
    app: HeldAgentGithubApp;
    vault: AgentAppKeyVault;
  }): Promise<GithubAppMinter> {
    const { workspaceId, agentProfileId, app } = props;
    const fingerprint = `${app.appId}:${app.installationId}:${app.updatedAt.toISOString()}`;
    const kept = this.minters.get(agentProfileId);
    if (kept?.fingerprint === fingerprint) {
      return kept.minter;
    }

    const privateKey = await props.vault.open({ workspaceId, agentProfileId });
    if (privateKey === null) {
      this.minters.delete(agentProfileId);
      await this.apps.markBroken({
        workspaceId,
        agentProfileId,
        updatedAt: app.updatedAt,
        reason: unopenableKeyReason,
      });
      throw new AgentGithubAppNotConnectedError({ agentProfileId });
    }
    const minter = this.minting.minterFor({
      appId: app.appId,
      slug: app.slug,
      installationId: app.installationId,
      privateKey,
    });
    this.minters.set(agentProfileId, { fingerprint, minter });
    return minter;
  }
}
