import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  ada,
  agents,
  DeploymentBeforeLoanLenders,
  grace,
  tokens,
} from '#src/agent-profiles/repositories/claude-token-loans/__tests__/support/deployment-before-loan-lenders.ts';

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
