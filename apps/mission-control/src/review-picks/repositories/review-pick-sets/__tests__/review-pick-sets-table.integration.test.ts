import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  ada,
  DeploymentBeforeReviewPickWorkspaces,
  first,
  grace,
  linus,
  second,
} from '#src/review-picks/__tests__/support/migrations/deployment-before-review-pick-workspaces.ts';

const databaseUrl = inject('databaseUrl');

const storedSets = `select pull_request_node_id as "nodeId", workspace_id as "workspaceId" from review_pick_set order by 1, 2`;
const storedTriggers = `select user_id as "userId", pull_request_node_id as "nodeId", workspace_id as "workspaceId" from review_pick_trigger order by 2, 1, 3`;

describe.skipIf(databaseUrl === null)('giving review picks a workspace', () => {
  let deployment: DeploymentBeforeReviewPickWorkspaces;

  beforeAll(async () => {
    deployment = await DeploymentBeforeReviewPickWorkspaces.create({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_review_pick_workspaces',
    });
    await deployment.workspace({
      id: first,
      members: [ada],
      pulls: [['PR_first', 'PR_both'], ['PR_first']],
    });
    await deployment.workspace({
      id: second,
      members: [ada, grace],
      pulls: [['PR_second', 'PR_both']],
    });
    await deployment.sets(['PR_first', 'PR_second', 'PR_both', 'PR_gone']);
    await deployment.triggers([
      [ada, 'PR_first'],
      [linus, 'PR_second'],
      [ada, 'PR_both'],
      [grace, 'PR_both'],
      [linus, 'PR_both'],
      [ada, 'PR_gone'],
    ]);
    await deployment.upgrade();
  }, 60_000);

  afterAll(async () => {
    await deployment?.database.close();
  });

  it('keeps a set only when the connections of exactly one workspace hold its pull request', async () => {
    await expect(deployment.rows(storedSets)).resolves.toEqual([
      { nodeId: 'PR_first', workspaceId: first },
      { nodeId: 'PR_second', workspaceId: second },
    ]);
  });

  it('gives a trigger to the one workspace holding its pull request, or to each such workspace the person belongs to, and drops the rest', async () => {
    await expect(deployment.rows(storedTriggers)).resolves.toEqual([
      { userId: ada, nodeId: 'PR_both', workspaceId: first },
      { userId: ada, nodeId: 'PR_both', workspaceId: second },
      { userId: grace, nodeId: 'PR_both', workspaceId: second },
      { userId: ada, nodeId: 'PR_first', workspaceId: first },
      { userId: linus, nodeId: 'PR_second', workspaceId: second },
    ]);
  });

  it('keeps when each trigger was first asked for', async () => {
    await expect(
      deployment.rows(
        `select distinct first_requested_at = '2026-01-02T00:00:00Z' as "kept" from review_pick_trigger`,
      ),
    ).resolves.toEqual([{ kept: true }]);
  });
});

describe.skipIf(databaseUrl === null)(
  'giving review picks a workspace where there is none',
  () => {
    it.each([
      { case: 'with no rows', name: 'empty', rows: false },
      { case: 'with rows nobody can hold', name: 'orphaned', rows: true },
    ])(
      'upgrades a database $case',
      async ({ name, rows }) => {
        const deployment = await DeploymentBeforeReviewPickWorkspaces.create({
          serverUrl: databaseUrl ?? '',
          name: `dash_test_review_pick_workspaces_${name}`,
        });
        if (rows) {
          await deployment.sets(['PR_gone']);
          await deployment.triggers([[ada, 'PR_gone']]);
        }

        await deployment.upgrade();

        await expect(deployment.rows(storedSets)).resolves.toEqual([]);
        await expect(deployment.rows(storedTriggers)).resolves.toEqual([]);
        await expect(
          deployment.rows(`select id from workspace`),
        ).resolves.toEqual([]);
        await deployment.database.close();
      },
      60_000,
    );
  },
);
