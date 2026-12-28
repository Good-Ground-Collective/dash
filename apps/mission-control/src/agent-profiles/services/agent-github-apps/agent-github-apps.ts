import { z } from 'zod';

import type { AgentGithubAppConnection } from '#src/agent-profiles/contracts/agent-github-app.ts';
import type { AgentGithubAppKey } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';
import type {
  GithubAppCheck,
  GithubAppMinting,
} from '#src/agent-profiles/contracts/github-app-minting.ts';
import {
  AgentIdentityUnavailableError,
  GithubAppRejectedError,
  GithubUnreachableError,
} from '#src/agent-profiles/errors.ts';
import type { AgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import type { HeldAgentGithubApp } from '#src/agent-profiles/services/agent-app-key-vault/held-agent-github-app.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

const verifiedAgentGithubAppsPropsSchema = z.object({
  vault: z.custom<AgentAppKeyVault>().nullable(),
  minting: z.custom<GithubAppMinting>(),
});

/** The GitHub Apps agents act as. While agent identities are turned off, every change throws `AgentIdentityUnavailableError` and no profile has an App. */
export interface AgentGithubApps {
  /** Stores the App once GitHub vouches for it. Throws `GithubAppRejectedError` for an unfit App and `GithubUnreachableError` when GitHub could not be asked. Nothing is stored when it throws. */
  connect(props: {
    workspaceId: string;
    agentProfileId: string;
    app: AgentGithubAppConnection;
  }): Promise<void>;
  /** False when the profile had no App. `withdraw` is as for `AgentGithubAppRepository.remove`. */
  disconnect(
    props: AgentGithubAppKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean>;
  listFor(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<Map<string, HeldAgentGithubApp>>;
}

export class VerifiedAgentGithubApps implements AgentGithubApps {
  private readonly vault: AgentAppKeyVault | null;
  private readonly minting: GithubAppMinting;

  constructor(props: z.input<typeof verifiedAgentGithubAppsPropsSchema>) {
    const parsed = verifiedAgentGithubAppsPropsSchema.parse(props);
    this.vault = parsed.vault;
    this.minting = parsed.minting;
  }

  async connect(props: {
    workspaceId: string;
    agentProfileId: string;
    app: AgentGithubAppConnection;
  }): Promise<void> {
    const vault = this.requireVault();
    const check = await this.check(props.app);
    if (!check.ok) {
      throw new GithubAppRejectedError(check);
    }
    await vault.hold({
      workspaceId: props.workspaceId,
      agentProfileId: props.agentProfileId,
      ...props.app,
      botLogin: check.botLogin,
    });
  }

  async disconnect(
    props: AgentGithubAppKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean> {
    return this.requireVault().discard(props, withdraw);
  }

  async listFor(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<Map<string, HeldAgentGithubApp>> {
    return this.vault === null ? new Map() : this.vault.describeEach(props);
  }

  private requireVault(): AgentAppKeyVault {
    if (this.vault === null) {
      throw new AgentIdentityUnavailableError();
    }
    return this.vault;
  }

  private async check(app: AgentGithubAppConnection): Promise<GithubAppCheck> {
    try {
      return await this.minting.verify(app);
    } catch (cause) {
      throw new GithubUnreachableError({ cause });
    }
  }
}
