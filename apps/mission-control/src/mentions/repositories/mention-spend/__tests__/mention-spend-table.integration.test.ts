import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  ada,
  DeploymentBeforeWorkspaceSpend,
  away,
} from '#src/spend/__tests__/support/deployment-before-workspace-spend.ts';
import { Refusal } from '#src/workspaces/__tests__/support/same-workspace/refusal.ts';

const databaseUrl = inject('databaseUrl');
const newer = 'f0000000-0000-4000-8000-00000000000c';
const mentionId = 'f0000000-0000-4000-8000-0000000000d1';

const byWorkspace =
  'select cost_micro_usd::int as cost, mention_id as "mentionId", workspace_id as "workspaceId" from mention_spend order by cost_micro_usd';

class Spend {
  static row(mention: string | null, costMicroUsd: number): string {
    const id = mention === null ? 'null' : `'${mention}'`;
    return `insert into mention_spend (mention_id, status, cost_micro_usd, spent_at) values (${id}, 'classified', ${costMicroUsd}, now())`;
  }
}

describe.skipIf(databaseUrl === null)(
  'the upgrade to mention spend by workspace',
  () => {
    let deployment: DeploymentBeforeWorkspaceSpend;

    beforeAll(async () => {
      deployment = await DeploymentBeforeWorkspaceSpend.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_mention_spend_upgrade',
        workspaceIds: [away, newer],
      });
      await deployment.run([
        `insert into mention (id, workspace_id, user_id, provider, external_id, url, kind, author_handle, author_name, text, subject, mentioned_at) values ('${mentionId}', '${newer}', '${ada}', 'jira', '1', 'https://example.com', 'comment', 'grace', 'Grace', 'Ready?', 'DL-1', now())`,
        Spend.row(mentionId, 1),
        Spend.row(null, 2),
      ]);
      await deployment.upgrade();
    });

    afterAll(async () => {
      await deployment.close();
    });

    it('follows the mention, and else goes to the oldest workspace while the founding one is missing', async () => {
      await expect(deployment.rows(byWorkspace)).resolves.toEqual([
        { cost: 1, mentionId, workspaceId: newer },
        { cost: 2, mentionId: null, workspaceId: away },
      ]);
    });

    it('refuses a row naming another workspace’s mention', async () => {
      await expect(
        deployment.run([
          `insert into mention_spend (workspace_id, mention_id, status, spent_at) values ('${away}', '${mentionId}', 'failed', now())`,
        ]),
      ).rejects.toMatchObject(
        Refusal.saying('violates foreign key constraint'),
      );
    });

    it('empties only the mention when it is forgotten', async () => {
      await deployment.run([`delete from mention where id = '${mentionId}'`]);

      await expect(deployment.rows(byWorkspace)).resolves.toMatchObject([
        { cost: 1, mentionId: null, workspaceId: newer },
        { cost: 2 },
      ]);
    });
  },
);
