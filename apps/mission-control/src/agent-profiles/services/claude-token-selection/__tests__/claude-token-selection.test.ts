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

describe('LentClaudeTokenSelection.standingFor', () => {
  it('tells how the token a claim would pick stands, noting no use', async () => {
    const store = new InMemoryLentClaudeTokenStore();
    const claudeTokens = new LentClaudeTokenWorld({ store });
    const agentId = await claudeTokens.addAgent();
    const id = await claudeTokens.lend({ agentId });
    const asked = { agentProfileId: agentId, now: new Date() };

    await expect(claudeTokens.selection.standingFor(asked)).resolves.toEqual({
      label: 'Laptop',
      rejected: false,
      headroom: 1,
      resetsAt: null,
    });
    await expect(store.tokens.find({ id })).resolves.toMatchObject({
      lastUsedAt: null,
    });
  });

  it('names a pinned token that waits on its reset', async () => {
    const store = new InMemoryLentClaudeTokenStore();
    const claudeTokens = new LentClaudeTokenWorld({ store });
    const agentId = await claudeTokens.addAgent();
    const id = await claudeTokens.lend({ agentId, pinned: true });
    const now = new Date('2026-12-24T12:00:00Z');
    const resetsAt = new Date('2026-12-24T15:00:00Z');
    await store.tokens.recordReading({
      id,
      reading: {
        fiveHourUtilization: 1,
        fiveHourResetsAt: resetsAt,
        rateLimitStatus: 'rejected',
        observedAt: now,
      },
    });

    await expect(
      claudeTokens.selection.standingFor({ agentProfileId: agentId, now }),
    ).resolves.toEqual({
      label: 'Laptop',
      rejected: true,
      headroom: 0,
      resetsAt,
    });
  });

  it('answers nothing for a token not lent to the agent', async () => {
    const claudeTokens = new LentClaudeTokenWorld({
      store: new InMemoryLentClaudeTokenStore(),
    });
    const agentId = await claudeTokens.addAgent();
    await claudeTokens.lend({ agentId });

    await expect(
      claudeTokens.selection.standingFor({
        agentProfileId: agentId,
        claudeTokenId: crypto.randomUUID(),
        now: new Date(),
      }),
    ).resolves.toBeNull();
  });
});
