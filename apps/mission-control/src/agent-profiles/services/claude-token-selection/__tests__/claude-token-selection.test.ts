import { describe, expect, it } from 'vitest';

import { LentClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import { InMemoryLentClaudeTokenStore } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-lent-claude-token-store.ts';
import { LentClaudeTokenWorld } from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';

describe('LentClaudeTokenSelection', () => {
  it('finds no usable token for an agent whose tokens no longer open', async () => {
    const store = new InMemoryLentClaudeTokenStore();
    const claudeTokens = new LentClaudeTokenWorld({ store });
    const agentId = await claudeTokens.addAgent();
    await claudeTokens.lend({ agentId });
    const unsealing = new LentClaudeTokenSelection({
      lent: store.lent,
      vault: new SealedClaudeTokenVault({
        tokens: store.tokens,
        cipher: null,
      }),
    });
    const asked = { agentProfileIds: [agentId], now: new Date() };

    await expect(
      claudeTokens.selection.agentsWithUsableToken(asked),
    ).resolves.toEqual(new Set([agentId]));
    await expect(unsealing.agentsWithUsableToken(asked)).resolves.toEqual(
      new Set(),
    );
  });
});
