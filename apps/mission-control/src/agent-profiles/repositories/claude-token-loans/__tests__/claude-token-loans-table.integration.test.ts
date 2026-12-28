import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { ClaudeTokenLoanCases } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-loan-cases.ts';
import { PerTestAgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/per-test-agent-profiles-database.ts';
import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import {
  ada,
  agents,
  DeploymentBeforeLoanLenders,
  grace,
  tokens,
} from '#src/agent-profiles/repositories/claude-token-loans/__tests__/support/deployment-before-loan-lenders.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)('naming the lender of each loan', () => {
  let deployment: DeploymentBeforeLoanLenders | undefined;

  beforeAll(async () => {
    deployment = await DeploymentBeforeLoanLenders.create(
      'dash_test_loan_lenders',
    );
    await deployment.storeLoans();
    await deployment.upgrade();
  }, 60_000);

  afterAll(async () => {
    await deployment?.database.close();
  });

  it('keeps every loan and pin, each lent by the token’s owner, member or not', async () => {
    await expect(deployment?.loans()).resolves.toEqual([
      {
        claudeTokenId: tokens.adas,
        agentProfileId: agents.scout,
        lenderUserId: ada,
        pinned: true,
      },
      {
        claudeTokenId: tokens.adasSpare,
        agentProfileId: agents.scout,
        lenderUserId: ada,
        pinned: false,
      },
      {
        claudeTokenId: tokens.graces,
        agentProfileId: agents.weaver,
        lenderUserId: grace,
        pinned: true,
      },
    ]);
  });

  it('then lets each lender pin one token on an agent, and no lender two', async () => {
    await deployment?.rows(
      `insert into claude_token_loan (claude_token_id, agent_profile_id, lender_user_id, pinned) values ('${tokens.graces}', '${agents.scout}', '${grace}', true)`,
    );

    await expect(
      deployment?.rows(
        `update claude_token_loan set pinned = true where claude_token_id = '${tokens.adasSpare}'`,
      ),
    ).rejects.toMatchObject({
      cause: {
        code: '23505',
        constraint: 'claude_token_loan_lender_pinned_unique',
      },
    });
  });
});

describe.skipIf(databaseUrl === null)(
  'naming lenders where nothing is lent',
  () => {
    let deployment: DeploymentBeforeLoanLenders | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeLoanLenders.create(
        'dash_test_loan_lenders_none',
      );
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('upgrades the empty table', async () => {
      await expect(deployment?.loans()).resolves.toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)('the Claude token loans table', () => {
  const opened = PerTestAgentProfilesDatabase.named(
    'dash_test_claude_token_loan_rows',
  );

  it('refuses a lender’s second pinned token on a profile', async () => {
    const { agentProfileId, first, second } =
      await ClaudeTokenLoanCases.arrange(opened());

    const pinnedByAda = {
      agentProfileId,
      lenderUserId: agentProfilePeople.ada,
      pinned: true,
    };

    await expect(
      opened()
        .database.system.insert(claudeTokenLoanTable)
        .values([
          { ...pinnedByAda, claudeTokenId: first },
          { ...pinnedByAda, claudeTokenId: second },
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
      opened().database.system.insert(claudeTokenLoanTable).values({
        agentProfileId,
        claudeTokenId: first,
        lenderUserId: agentProfilePeople.grace,
      }),
    ).rejects.toMatchObject({
      cause: { code: '23503', constraint: 'claude_token_loan_token_lender_fk' },
    });
  });

  it('drops the loans of a deleted profile', async () => {
    const { agentProfileId, first } =
      await ClaudeTokenLoanCases.arrange(opened());
    await opened().database.system.insert(claudeTokenLoanTable).values({
      agentProfileId,
      claudeTokenId: first,
      lenderUserId: agentProfilePeople.ada,
    });

    await opened()
      .database.system.delete(agentProfileTable)
      .where(eq(agentProfileTable.id, agentProfileId));

    expect(
      await opened().database.system.select().from(claudeTokenLoanTable),
    ).toEqual([]);
  });
});
