import { afterEach, describe, expect, inject, it } from 'vitest';

import {
  ada,
  anvil,
  DeploymentBeforeMemberTaskAccess,
  forge,
  grace,
} from '#src/tasks/repositories/task-settings/__tests__/support/deployment-before-member-task-access.ts';

let deployment: DeploymentBeforeMemberTaskAccess;
afterEach(async () => {
  await deployment.database.close();
});

const benchLimits = `select bench_id as "benchId", task_time_limit_minutes as "minutes", updated_by as "updatedBy" from task_bench_settings order by bench_id`;

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading bench limits to one row per bench',
  () => {
    it('keeps the pairer’s row over a newer one, and records them as who saved it', async () => {
      deployment = await DeploymentBeforeMemberTaskAccess.create(
        'dash_test_member_access_pairer',
      );
      await deployment.storeBenches();
      await deployment.benchLimits([
        { ownerUserId: ada, benchId: forge, minutes: 40, day: 1 },
        { ownerUserId: grace, benchId: forge, minutes: 50, day: 2 },
      ]);

      await deployment.upgrade();

      await expect(deployment.rows(benchLimits)).resolves.toEqual([
        { benchId: forge, minutes: 40, updatedBy: ada },
      ]);
    });

    it('keeps the newest row without one of the pairer’s, and a single row as it is', async () => {
      deployment = await DeploymentBeforeMemberTaskAccess.create(
        'dash_test_member_access_newest',
      );
      await deployment.storeBenches();
      const linus = 'f0000000-0000-4000-8000-0000000000a3';
      await deployment.run([
        `insert into "user" (id, name, email, kind) values ('${linus}', 'Linus', 'linus@example.com', 'user')`,
      ]);
      await deployment.benchLimits([
        { ownerUserId: linus, benchId: forge, minutes: 40, day: 1 },
        { ownerUserId: grace, benchId: forge, minutes: 50, day: 2 },
        { ownerUserId: grace, benchId: anvil, minutes: 70, day: 1 },
      ]);

      await deployment.upgrade();

      await expect(deployment.rows(benchLimits)).resolves.toEqual([
        { benchId: forge, minutes: 50, updatedBy: grace },
        { benchId: anvil, minutes: 70, updatedBy: grace },
      ]);
    });
  },
);
