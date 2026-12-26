import { beforeEach, describe, expect, inject, it } from 'vitest';

import {
  agentProfilePeople,
  otherAgentWorkspaceId,
} from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { PerTestAgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/per-test-agent-profiles-database.ts';
import {
  ClaudeTokenLoanCases,
  type ClaudeTokenLoanStores,
} from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-loan-cases.ts';
import { InMemoryClaudeTokenLoans } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-token-loans.ts';
import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import { FoundingMembers } from '#src/workspaces/__tests__/support/founding-members.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('Claude token loans in memory', () => {
  let stores: ClaudeTokenLoanStores;
  beforeEach(() => {
    const profiles = new InMemoryAgentProfiles();
    const tokens = new InMemoryClaudeTokens();
    const workspaces = FoundingMembers.of(Object.values(agentProfilePeople));
    stores = {
      profiles,
      tokens,
      loans: new InMemoryClaudeTokenLoans({ profiles, tokens, workspaces }),
      leave: async (userId) => {
        workspaces.removeMember({ userId, workspaceId: foundingWorkspaceId });
      },
      joinOther: async (userId) => {
        await workspaces.addMember({
          userId,
          workspaceId: otherAgentWorkspaceId,
          role: 'member',
        });
      },
    };
  });
  ClaudeTokenLoanCases.define(() => stores);
});

const { ada, grace } = agentProfilePeople;

const databaseUrl = inject('databaseUrl');
describe.skipIf(databaseUrl === null)('Claude token loans in Postgres', () => {
  const opened = PerTestAgentProfilesDatabase.named(
    'dash_test_claude_token_loans',
  );
  ClaudeTokenLoanCases.define(() => {
    const { profiles, tokens, loans } = opened();
    return {
      profiles,
      tokens,
      loans,
      leave: (userId) => opened().leave(userId),
      joinOther: (userId) => opened().joinOther(userId),
    };
  });

  const lendAtOnce = async () => {
    const { loans } = opened();
    const arranged = await ClaudeTokenLoanCases.arrange(opened());
    const { agentProfileId } = arranged;
    const pinning = (lenderUserId: string, claudeTokenId: string) =>
      loans.replace({
        workspaceId: foundingWorkspaceId,
        lenderUserId,
        agentProfileId,
        loans: [{ claudeTokenId, pinned: true }],
      });

    await Promise.all([
      pinning(ada, arranged.first),
      pinning(grace, arranged.graces),
      pinning(ada, arranged.second),
    ]);

    const listed = await loans.listFor({
      claudeTokenIds: [arranged.first, arranged.second, arranged.graces],
      workspaceId: foundingWorkspaceId,
    });

    return { ...arranged, listed };
  };

  it('keeps both members’ loans when they save at once, and one of a lender’s own two saves', async () => {
    for (let round = 0; round < 5; round += 1) {
      await opened().reset();

      const { agentProfileId, first, second, graces, listed } =
        await lendAtOnce();

      const pinnedHere = [{ agentProfileId, pinned: true }];
      const adasListed = [first, second].filter((id) => listed.has(id));
      expect(listed.get(graces)).toEqual(pinnedHere);
      expect(adasListed.map((id) => listed.get(id))).toEqual([pinnedHere]);
    }
  });
});
