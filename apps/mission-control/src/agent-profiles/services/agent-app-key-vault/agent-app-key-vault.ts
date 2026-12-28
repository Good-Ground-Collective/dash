import { z } from 'zod';

import type {
  AgentGithubApp,
  AgentGithubAppKey,
  AgentGithubAppRepository,
} from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';
import type { HeldAgentGithubApp } from '#src/agent-profiles/services/agent-app-key-vault/held-agent-github-app.ts';
import { SealedTokenError } from '#src/connections/errors.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

const sealedAgentAppKeyVaultPropsSchema = z.object({
  keys: z.custom<AgentGithubAppRepository>(),
  cipher: z.custom<TokenCipher>(),
});

/** Keeps each agent's GitHub App private key sealed at rest, and opens it only to mint tokens. */
export interface AgentAppKeyVault {
  /** Seals the key and stores it with the App's details, replacing the profile's earlier App. */
  hold(props: {
    workspaceId: string;
    agentProfileId: string;
    appId: string;
    slug: string;
    installationId: string;
    botLogin: string;
    privateKey: string;
  }): Promise<void>;
  describe(props: AgentGithubAppKey): Promise<HeldAgentGithubApp | null>;
  /** The Apps of those profiles that have one, by profile id. */
  describeEach(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<Map<string, HeldAgentGithubApp>>;
  /** The key, or null when there is none or it no longer opens, as after the app key secret changed: someone who manages connections adds it again. */
  open(props: AgentGithubAppKey): Promise<string | null>;
  /** False when the profile had no App. `withdraw` is as for `AgentGithubAppRepository.remove`. */
  discard(
    props: AgentGithubAppKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean>;
}

/** App keys sealed with the app key secret, bound to their profile so a sealed value can't be moved to another. */
export class SealedAgentAppKeyVault implements AgentAppKeyVault {
  private readonly keys: AgentGithubAppRepository;
  private readonly cipher: TokenCipher;

  constructor(props: z.input<typeof sealedAgentAppKeyVaultPropsSchema>) {
    const parsed = sealedAgentAppKeyVaultPropsSchema.parse(props);
    this.keys = parsed.keys;
    this.cipher = parsed.cipher;
  }

  async hold(props: {
    workspaceId: string;
    agentProfileId: string;
    appId: string;
    slug: string;
    installationId: string;
    botLogin: string;
    privateKey: string;
  }): Promise<void> {
    const { privateKey, ...details } = props;
    await this.keys.save({
      ...details,
      sealedPrivateKey: this.cipher.seal({
        plaintext: privateKey,
        context: SealedAgentAppKeyVault.context(props.agentProfileId),
      }),
      checkedAt: new Date(),
    });
  }

  async describe(props: AgentGithubAppKey): Promise<HeldAgentGithubApp | null> {
    const stored = await this.keys.find(props);
    return stored === null ? null : SealedAgentAppKeyVault.held(stored);
  }

  async describeEach(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<Map<string, HeldAgentGithubApp>> {
    const stored = await this.keys.listFor(props);
    return new Map(
      stored.map((app) => [
        app.agentProfileId,
        SealedAgentAppKeyVault.held(app),
      ]),
    );
  }

  async open(props: AgentGithubAppKey): Promise<string | null> {
    const stored = await this.keys.find(props);
    if (stored === null) {
      return null;
    }
    try {
      return this.cipher.open({
        sealed: stored.sealedPrivateKey,
        context: SealedAgentAppKeyVault.context(props.agentProfileId),
      });
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  async discard(
    props: AgentGithubAppKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean> {
    return this.keys.remove(props, withdraw);
  }

  private static held(app: AgentGithubApp): HeldAgentGithubApp {
    return {
      appId: app.appId,
      slug: app.slug,
      installationId: app.installationId,
      botLogin: app.botLogin,
      checkedAt: app.checkedAt,
      broken:
        app.brokenAt === null
          ? null
          : { at: app.brokenAt, reason: app.brokenReason ?? '' },
      updatedAt: app.updatedAt,
    };
  }

  private static context(agentProfileId: string): string {
    return `${agentProfileId}:github-app-key`;
  }
}
