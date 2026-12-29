import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  ada,
  DeploymentBeforeWorkspaceSpend,
  away,
  grace,
} from '#src/spend/__tests__/support/deployment-before-workspace-spend.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const founding = foundingWorkspaceId;

const byWorkspace =
  'select cost_micro_usd::int as cost, workspace_id as "workspaceId" from agent_summary_spend order by cost_micro_usd';

class Spend {
  /** One summary spend row of the person's, told apart by what it cost. */
  static row(userId: string | null, costMicroUsd: number): string {
    const owner = userId === null ? 'null' : `'${userId}'`;
    return `insert into agent_summary_spend (user_id, status, cost_micro_usd, spent_at) values (${owner}, 'written', ${costMicroUsd}, now())`;
  }
}

describe.skipIf(databaseUrl === null)(
  'the upgrade to summary spend by workspace',
  () => {
    let deployment: DeploymentBeforeWorkspaceSpend;

    beforeAll(async () => {
      deployment = await DeploymentBeforeWorkspaceSpend.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_summary_spend_upgrade',
        workspaceIds: [away, founding],
      });
      await deployment.addServiceAccount({
        ownerUserId: ada,
        workspaceId: away,
        principalId: 'f0000000-0000-4000-8000-0000000000f1',
      });
      for (const [workspaceId, principalId] of [
        [away, 'f0000000-0000-4000-8000-0000000000f2'],
        [founding, 'f0000000-0000-4000-8000-0000000000f3'],
      ] as const) {
        await deployment.addServiceAccount({
          ownerUserId: grace,
          workspaceId,
          principalId,
        });
      }
      await deployment.run([
        Spend.row(ada, 1),
        Spend.row(grace, 2),
        Spend.row(null, 3),
      ]);
      await deployment.upgrade();
    });

    afterAll(async () => {
      await deployment.close();
    });

    it('follows the person’s service accounts, and else goes to the founding workspace', async () => {
      await expect(deployment.rows(byWorkspace)).resolves.toEqual([
        { cost: 1, workspaceId: away },
        { cost: 2, workspaceId: founding },
        { cost: 3, workspaceId: founding },
      ]);
    });
  },
);
