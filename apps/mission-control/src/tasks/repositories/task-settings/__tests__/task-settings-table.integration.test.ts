import { afterEach, describe, expect, inject, it } from 'vitest';

import {
  ada,
  anvil,
  away,
  DeploymentBeforeMemberTaskAccess,
  forge,
  grace,
  home,
} from '#src/tasks/__tests__/support/migrations/deployment-before-member-task-access.ts';

let deployment: DeploymentBeforeMemberTaskAccess;
afterEach(async () => {
  await deployment.database.close();
});

const benchLimits = `select bench_id as "benchId", task_time_limit_minutes as "minutes", updated_by as "updatedBy" from task_bench_settings order by bench_id`;
const defaults = `select owner_user_id as "ownerUserId", workspace_id as "workspaceId", default_bench_id as "defaultBenchId" from task_settings order by owner_user_id`;

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading default benches to one per workspace',
  () => {
    it('files each default under its bench’s workspace, and drops a row with none', async () => {
      deployment = await DeploymentBeforeMemberTaskAccess.create(
        'dash_test_member_access_defaults',
      );
      await deployment.storeBenches();
      await deployment.defaultBench(ada, anvil);
      await deployment.defaultBench(grace, null);

      await deployment.upgrade();

      await expect(deployment.rows(defaults)).resolves.toEqual([
        { ownerUserId: ada, workspaceId: away, defaultBenchId: anvil },
      ]);
      await deployment.run([
        `insert into task_settings (owner_user_id, workspace_id, default_bench_id) values ('${ada}', '${home}', '${forge}')`,
      ]);
      const stored = await deployment.rows(defaults);
      expect(stored).toHaveLength(2);
      expect(stored).toEqual(
        expect.arrayContaining([
          { ownerUserId: ada, workspaceId: away, defaultBenchId: anvil },
          { ownerUserId: ada, workspaceId: home, defaultBenchId: forge },
        ]),
      );
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading an empty deployment',
  () => {
    it('upgrades a database with no workspace', async () => {
      deployment = await DeploymentBeforeMemberTaskAccess.create(
        'dash_test_member_access_empty',
      );

      await deployment.upgrade();

      await expect(deployment.rows(benchLimits)).resolves.toEqual([]);
      await expect(deployment.rows(defaults)).resolves.toEqual([]);
      await expect(
        deployment.rows(`select id from workspace`),
      ).resolves.toEqual([]);
    });
  },
);
