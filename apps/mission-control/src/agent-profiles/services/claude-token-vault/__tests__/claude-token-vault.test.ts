import { beforeEach, describe, expect, it } from 'vitest';

import { agentProfileOwners } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import {
  ClaudeTokenFixtures,
  fakeClaudeTokens,
} from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { ClaudeTokensUnavailableError } from '#src/agent-profiles/errors.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

const { ada } = agentProfileOwners;

describe('SealedClaudeTokenVault', () => {
  let tokens: InMemoryClaudeTokens;
  let vault: SealedClaudeTokenVault;
  beforeEach(() => {
    tokens = new InMemoryClaudeTokens();
    vault = new SealedClaudeTokenVault({
      tokens,
      cipher: ClaudeTokenFixtures.cipher(),
    });
  });

  it('stores the token sealed for its own row, and describes it without the value', async () => {
    const held = await ClaudeTokenFixtures.heldIn(vault);
    const stored = await tokens.find({ id: held.id });
    const described = await vault.describe({ ownerUserId: ada, id: held.id });

    expect(JSON.stringify(stored)).not.toContain(fakeClaudeTokens.first);
    expect(
      ClaudeTokenFixtures.cipher().open({
        sealed: stored?.sealedToken ?? '',
        context: `${held.id}:claude-token`,
      }),
    ).toBe(fakeClaudeTokens.first);
    expect(described).toMatchObject({ lastFour: 'AAAA' });
    expect(described).not.toHaveProperty('sealedToken');
  });

  it('opens the latest value', async () => {
    const { id } = await ClaudeTokenFixtures.heldIn(vault);
    await vault.replaceValue({
      ownerUserId: ada,
      id,
      token: fakeClaudeTokens.second,
    });

    expect(await vault.open({ id })).toBe(fakeClaudeTokens.second);
  });

  it('opens nothing for a value moved from another row', async () => {
    const first = await ClaudeTokenFixtures.heldIn(vault);
    const second = await ClaudeTokenFixtures.heldIn(vault);
    tokens.record({
      id: second.id,
      changes: {
        sealedToken: (await tokens.find({ id: first.id }))?.sealedToken ?? '',
      },
    });

    expect(await vault.open({ id: second.id })).toBeNull();
  });

  it('without a secret, still describes tokens but neither seals nor opens', async () => {
    const { id } = await ClaudeTokenFixtures.heldIn(vault);
    const unsealing = new SealedClaudeTokenVault({ tokens, cipher: null });

    await expect(
      unsealing.hold({
        ownerUserId: ada,
        label: 'Desk',
        token: fakeClaudeTokens.second,
      }),
    ).rejects.toThrow(ClaudeTokensUnavailableError);
    expect(await unsealing.list({ ownerUserId: ada })).toHaveLength(1);
    expect(await unsealing.open({ id })).toBeNull();
  });
});
