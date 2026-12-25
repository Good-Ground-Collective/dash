import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import type { ClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

/** Made-up Claude tokens. None has ever been issued. */
export const fakeClaudeTokens = {
  first: 'sk-ant-oat01-test-first-value-AAAA',
  second: 'sk-ant-oat01-test-second-value-BBBB',
} as const;

export class ClaudeTokenFixtures {
  static cipher(): TokenCipher {
    return new AesGcmTokenCipher({
      secret: 'claude-token-secret-used-only-by-tests',
    });
  }

  /** A token of Ada's, held by `vault`. */
  static heldIn(vault: ClaudeTokenVault) {
    return vault.hold({
      ownerUserId: agentProfilePeople.ada,
      label: 'Laptop',
      token: fakeClaudeTokens.first,
    });
  }
}
