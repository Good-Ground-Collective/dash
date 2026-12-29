import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  DeploymentBeforeWorkspaceSpend,
  away,
} from '#src/spend/__tests__/support/deployment-before-workspace-spend.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const founding = foundingWorkspaceId;
const spentAt = '2026-11-10T00:00:00Z';

const byWorkspace =
  'select pull_request_node_id as "nodeId", workspace_id as "workspaceId" from review_pick_spend order by pull_request_node_id';

class Picks {
  static set(workspaceId: string, nodeId: string, pickedAt: string): string {
    return `insert into review_pick_set (workspace_id, pull_request_node_id, head_sha, status, picks, truncated, picked_at) values ('${workspaceId}', '${nodeId}', 'abc', 'empty', '[]', false, '${pickedAt}')`;
  }

  static spend(nodeId: string): string {
    return `insert into review_pick_spend (pull_request_node_id, head_sha, spent_at) values ('${nodeId}', 'abc', '${spentAt}')`;
  }
}

describe.skipIf(databaseUrl === null)(
  'the upgrade to review pick spend by workspace',
  () => {
    let deployment: DeploymentBeforeWorkspaceSpend;

    beforeAll(async () => {
      deployment = await DeploymentBeforeWorkspaceSpend.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_review_pick_spend_upgrade',
        workspaceIds: [away, founding],
      });
      await deployment.run([
        Picks.set(founding, 'PR_same_moment', '2026-11-11T00:00:00Z'),
        Picks.set(away, 'PR_same_moment', spentAt),
        Picks.set(away, 'PR_same_head', '2026-11-11T00:00:00Z'),
        Picks.spend('PR_same_moment'),
        Picks.spend('PR_same_head'),
        Picks.spend('PR_unknown'),
      ]);
      await deployment.upgrade();
    });

    afterAll(async () => {
      await deployment.close();
    });

    it('follows the pick set of the same call, then of the same head, then the founding workspace', async () => {
      await expect(deployment.rows(byWorkspace)).resolves.toEqual([
        { nodeId: 'PR_same_head', workspaceId: away },
        { nodeId: 'PR_same_moment', workspaceId: away },
        { nodeId: 'PR_unknown', workspaceId: founding },
      ]);
    });
  },
);
