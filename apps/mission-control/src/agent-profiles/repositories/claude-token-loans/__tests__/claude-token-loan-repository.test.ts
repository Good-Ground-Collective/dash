import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { AgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/agent-profiles-database.ts';
import {
  ClaudeTokenLoanCases,
  type ClaudeTokenLoanStores,
} from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-loan-cases.ts';
import { InMemoryClaudeTokenLoans } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-token-loans.ts';
import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';

describe('Claude token loans in memory', () => {
  let stores: ClaudeTokenLoanStores;
  beforeEach(() => {
    const profiles = new InMemoryAgentProfiles();
    const tokens = new InMemoryClaudeTokens();
    stores = {
      profiles,
      tokens,
      loans: new InMemoryClaudeTokenLoans({ profiles, tokens }),
    };
  });
  ClaudeTokenLoanCases.define(() => stores);
});

const databaseUrl = inject('databaseUrl');
describe.skipIf(databaseUrl === null)('Claude token loans in Postgres', () => {
  let store: AgentProfilesDatabase | undefined;
  beforeAll(async () => {
    if (databaseUrl !== null) {
      store = await AgentProfilesDatabase.open({
        serverUrl: databaseUrl,
        name: 'dash_test_claude_token_loans',
      });
    }
  });
  beforeEach(async () => {
    await store?.reset();
  });
  afterAll(async () => {
    await store?.close();
  });
  const opened = () => {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return store;
  };
  ClaudeTokenLoanCases.define(opened);

  it('refuses a second pinned token for a profile', async () => {
    const { agentProfileId, first, second } =
      await ClaudeTokenLoanCases.arrange(opened());

    await expect(
      opened()
        .database.orm.insert(claudeTokenLoanTable)
        .values([
          { agentProfileId, claudeTokenId: first, pinned: true },
          { agentProfileId, claudeTokenId: second, pinned: true },
        ]),
    ).rejects.toMatchObject({
      cause: { code: '23505', constraint: 'claude_token_loan_pinned_unique' },
    });
  });

  it('drops the loans of a deleted profile', async () => {
    const { agentProfileId, first } =
      await ClaudeTokenLoanCases.arrange(opened());
    await opened()
      .database.orm.insert(claudeTokenLoanTable)
      .values({ agentProfileId, claudeTokenId: first });

    await opened()
      .database.orm.delete(agentProfileTable)
      .where(eq(agentProfileTable.id, agentProfileId));

    expect(
      await opened().database.orm.select().from(claudeTokenLoanTable),
    ).toEqual([]);
  });
});
