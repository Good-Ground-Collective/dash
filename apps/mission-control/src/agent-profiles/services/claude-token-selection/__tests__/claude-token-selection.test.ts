import { describe, expect, it } from 'vitest';

import { RankedClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { InMemoryLentClaudeTokenStore } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-lent-claude-token-store.ts';
import { LentClaudeTokenWorld } from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { ada: starterUserId, grace: colleagueUserId } = agentProfilePeople;

describe('RankedClaudeTokenSelection', () => {
  it('finds no usable token for an agent whose tokens no longer open', async () => {
    const store = new InMemoryLentClaudeTokenStore();
    const claudeTokens = new LentClaudeTokenWorld({ store });
    const agentId = await claudeTokens.addAgent();
    await claudeTokens.lend({ agentId });
    const unsealing = new RankedClaudeTokenSelection({
      lent: store.lent,
      owned: store.owned,
      vault: new SealedClaudeTokenVault({
        tokens: store.tokens,
        cipher: null,
      }),
    });
    const asked = {
      workspaceId: foundingWorkspaceId,
      agentProfileIds: [agentId],
      starterUserId,
      now: new Date(),
    };

    await expect(
      claudeTokens.selection.agentsWithUsableToken(asked),
    ).resolves.toEqual(new Set([agentId]));
    await expect(unsealing.agentsWithUsableToken(asked)).resolves.toEqual(
      new Set(),
    );
  });
});

describe('RankedClaudeTokenSelection.standingFor', () => {
  it('tells how the token a claim would pick stands, noting no use', async () => {
    const store = new InMemoryLentClaudeTokenStore();
    const claudeTokens = new LentClaudeTokenWorld({ store });
    const agentId = await claudeTokens.addAgent();
    const id = await claudeTokens.lend({ agentId });
    const asked = {
      workspaceId: foundingWorkspaceId,
      agentProfileId: agentId,
      starterUserId,
      now: new Date(),
    };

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
    const asked = {
      workspaceId: foundingWorkspaceId,
      agentProfileId: agentId,
      starterUserId,
      now,
    };
    await store.tokens.recordReading({
      id,
      reading: {
        fiveHourUtilization: 1,
        fiveHourResetsAt: resetsAt,
        rateLimitStatus: 'rejected',
        observedAt: now,
      },
    });

    await expect(claudeTokens.selection.standingFor(asked)).resolves.toEqual({
      label: 'Laptop',
      rejected: true,
      headroom: 0,
      resetsAt,
    });
  });
});

describe('RankedClaudeTokenSelection.standingFor without a loan', () => {
  it('answers nothing for a token not lent to the agent', async () => {
    const claudeTokens = new LentClaudeTokenWorld({
      store: new InMemoryLentClaudeTokenStore(),
    });
    const agentId = await claudeTokens.addAgent();
    await claudeTokens.lend({ agentId });

    await expect(
      claudeTokens.selection.standingFor({
        workspaceId: foundingWorkspaceId,
        agentProfileId: agentId,
        starterUserId,
        claudeTokenId: crypto.randomUUID(),
        now: new Date(),
      }),
    ).resolves.toBeNull();
  });
});

describe('RankedClaudeTokenSelection for another person’s run', () => {
  it('neither counts, names nor chooses a token the starter did not lend', async () => {
    const claudeTokens = new LentClaudeTokenWorld({
      store: new InMemoryLentClaudeTokenStore(),
    });
    const agentId = await claudeTokens.addAgent();
    const claudeTokenId = await claudeTokens.lend({ agentId });
    const asked = {
      workspaceId: foundingWorkspaceId,
      agentProfileId: agentId,
      now: new Date(),
    };
    const colleague = { ...asked, starterUserId: colleagueUserId };
    const lender = { ...asked, starterUserId };
    const { selection } = claudeTokens;

    await expect(
      selection.isLent({ ...colleague, claudeTokenId }),
    ).resolves.toBe(false);
    await expect(selection.standingFor(colleague)).resolves.toBeNull();
    await expect(
      selection.standingFor({ ...colleague, claudeTokenId }),
    ).resolves.toBeNull();
    await expect(
      selection.agentsWithUsableToken({
        workspaceId: foundingWorkspaceId,
        agentProfileIds: [agentId],
        starterUserId: colleagueUserId,
        now: asked.now,
      }),
    ).resolves.toEqual(new Set());
    await expect(selection.isLent({ ...lender, claudeTokenId })).resolves.toBe(
      true,
    );
    await expect(selection.standingFor(lender)).resolves.toMatchObject({
      label: 'Laptop',
    });
  });
});

describe('RankedClaudeTokenSelection for a starter who left the workspace', () => {
  it('neither counts, names nor finds the token they lent', async () => {
    const store = new InMemoryLentClaudeTokenStore();
    const claudeTokens = new LentClaudeTokenWorld({ store });
    const agentId = await claudeTokens.addAgent();
    const claudeTokenId = await claudeTokens.lend({ agentId });
    const asked = {
      workspaceId: foundingWorkspaceId,
      agentProfileId: agentId,
      starterUserId,
      now: new Date(),
    };
    const { selection } = claudeTokens;

    store.workspaces.removeMember({
      userId: starterUserId,
      workspaceId: foundingWorkspaceId,
    });

    await expect(selection.isLent({ ...asked, claudeTokenId })).resolves.toBe(
      false,
    );
    await expect(selection.standingFor(asked)).resolves.toBeNull();
    await expect(
      selection.agentsWithUsableToken({
        workspaceId: foundingWorkspaceId,
        agentProfileIds: [agentId],
        starterUserId,
        now: asked.now,
      }),
    ).resolves.toEqual(new Set());
  });
});
