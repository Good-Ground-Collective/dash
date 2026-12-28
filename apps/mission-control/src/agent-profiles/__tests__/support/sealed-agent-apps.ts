import type { InMemoryAgentGithubApps } from '#src/agent-profiles/__tests__/support/in-memory-agent-github-apps.ts';
import { SealedAgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

export const heldAgentApp = {
  workspaceId: 'workspace-1',
  agentProfileId: 'profile-1',
  appId: '1234',
  slug: 'acme-agent',
  installationId: '42',
  botLogin: 'acme-agent[bot]',
  privateKey: 'first-private-key',
};

/** Vaults over one set of keys, sealing under a chosen secret. */
export class SealedAgentApps {
  static vault(
    keys: InMemoryAgentGithubApps,
    secret = 'first-secret-of-at-least-32-characters',
  ): SealedAgentAppKeyVault {
    return new SealedAgentAppKeyVault({
      keys,
      cipher: new AesGcmTokenCipher({ secret }),
    });
  }

  /** A vault over the same keys after the app key secret changed. */
  static rotatedVault(keys: InMemoryAgentGithubApps): SealedAgentAppKeyVault {
    return SealedAgentApps.vault(
      keys,
      'other-secret-of-at-least-32-characters',
    );
  }
}
