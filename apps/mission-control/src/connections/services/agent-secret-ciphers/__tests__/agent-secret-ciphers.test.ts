import { describe, expect, it } from 'vitest';

import { SealedTokenError } from '#src/connections/errors.ts';
import { AgentSecretCiphers } from '#src/connections/services/agent-secret-ciphers/agent-secret-ciphers.ts';

const secrets = {
  agentAppKeySecret: 'agent-app-key-secret-that-is-long-enough',
  claudeTokenSecret: 'claude-token-secret-that-is-long-enough',
};

describe('AgentSecretCiphers', () => {
  it('seals each kind under its own secret', () => {
    const { appKeys, claudeTokens } = new AgentSecretCiphers({ secrets });
    const context = 'row:column';
    const sealed = appKeys?.seal({ plaintext: 'key', context }) ?? '';

    expect(appKeys?.open({ sealed, context })).toBe('key');
    expect(() => claudeTokens?.open({ sealed, context })).toThrow(
      SealedTokenError,
    );
  });

  it('has no cipher for a secret that is unset', () => {
    const ciphers = new AgentSecretCiphers({
      secrets: { agentAppKeySecret: null, claudeTokenSecret: null },
    });

    expect(ciphers.appKeys).toBeNull();
    expect(ciphers.claudeTokens).toBeNull();
  });
});
