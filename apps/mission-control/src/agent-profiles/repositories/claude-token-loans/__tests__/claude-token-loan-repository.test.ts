import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, inject, it } from 'vitest';

import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { PerTestAgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/per-test-agent-profiles-database.ts';
import {
  ClaudeTokenLoanCases,
  type ClaudeTokenLoanStores,
} from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-loan-cases.ts';
import { InMemoryClaudeTokenLoans } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-token-loans.ts';
import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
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

    return loans.listFor({
      claudeTokenIds: [arranged.first, arranged.second, arranged.graces],
    });
  };

  it('keeps both members’ loans when they save at once, and one of a lender’s own two saves', async () => {
    for (let round = 0; round < 5; round += 1) {
      await opened().reset();

      const listed = await lendAtOnce();

      expect(listed.size).toBe(2);
    }
  });
});

describe.skipIf(databaseUrl === null)('the Claude token loans table', () => {
  const opened = PerTestAgentProfilesDatabase.named(
    'dash_test_claude_token_loan_rows',
  );

  it('refuses a second pinned token for a profile', async () => {
    const { agentProfileId, first, second } =
      await ClaudeTokenLoanCases.arrange(opened());

    await expect(
      opened()
        .database.orm.insert(claudeTokenLoanTable)
        .values([
          {
            agentProfileId,
            claudeTokenId: first,
            lenderUserId: ada,
            pinned: true,
          },
          {
            agentProfileId,
            claudeTokenId: second,
            lenderUserId: ada,
            pinned: true,
          },
        ]),
    ).rejects.toMatchObject({
      cause: {
        code: '23505',
        constraint: 'claude_token_loan_lender_pinned_unique',
      },
    });
  });

  it('refuses a loan whose lender does not own the token', async () => {
    const { agentProfileId, first } =
      await ClaudeTokenLoanCases.arrange(opened());

    await expect(
      opened()
        .database.orm.insert(claudeTokenLoanTable)
        .values({ agentProfileId, claudeTokenId: first, lenderUserId: grace }),
    ).rejects.toMatchObject({
      cause: { code: '23503', constraint: 'claude_token_loan_token_lender_fk' },
    });
  });

  it('drops the loans of a deleted profile', async () => {
    const { agentProfileId, first } =
      await ClaudeTokenLoanCases.arrange(opened());
    await opened()
      .database.orm.insert(claudeTokenLoanTable)
      .values({ agentProfileId, claudeTokenId: first, lenderUserId: ada });

    await opened()
      .database.orm.delete(agentProfileTable)
      .where(eq(agentProfileTable.id, agentProfileId));

    expect(
      await opened().database.orm.select().from(claudeTokenLoanTable),
    ).toEqual([]);
  });
});
