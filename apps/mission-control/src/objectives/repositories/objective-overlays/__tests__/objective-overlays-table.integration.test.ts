import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { DeploymentBeforeOverlayWorkspaces } from '#src/objectives/__tests__/support/workspaces/deployment-before-overlay-workspaces.ts';
import {
  personalOverlayIds,
  PersonalOverlayDeployments,
} from '#src/objectives/__tests__/support/workspaces/personal-overlay-deployments.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

const { ada, grace, linus, nobody, older, newer } = personalOverlayIds;

/** The orphans stored beside the single overlays, each expected where its overlay lands. */
const placedOrphans = [
  ['held-by-founding-and-older', foundingWorkspaceId, ada],
  ['held-by-newer', newer, ada],
  ['held-nowhere', foundingWorkspaceId, ada],
  ['no-membership', foundingWorkspaceId, nobody],
].map(([nodeId, workspaceId, updatedBy]) => ({
  nodeId,
  workspaceId,
  updatedBy,
  title: nodeId,
  kept: false,
}));

class OverlayUpgrade {
  /** A deployment to upgrade, in a database of its own, or none when there is no test Postgres. */
  static async of(
    name: string,
  ): Promise<DeploymentBeforeOverlayWorkspaces | undefined> {
    return databaseUrl === null
      ? undefined
      : DeploymentBeforeOverlayWorkspaces.open({
          serverUrl: databaseUrl,
          name,
        });
  }
}

describe.skipIf(databaseUrl === null)(
  'the migration that gives objective overlays a workspace',
  () => {
    let deployment: DeploymentBeforeOverlayWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await OverlayUpgrade.of('dash_test_overlay_workspaces');
      await PersonalOverlayDeployments.storeOneRowPerNode(deployment!);
      await deployment!.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('puts each row where a connection holds its node, then where its person belongs, the founding workspace first', async () => {
      expect(await deployment!.overlays()).toEqual([
        { nodeId: 'first-joined', workspaceId: newer, updatedBy: linus },
        {
          nodeId: 'held-by-founding-and-older',
          workspaceId: foundingWorkspaceId,
          updatedBy: ada,
        },
        { nodeId: 'held-by-newer', workspaceId: newer, updatedBy: ada },
        {
          nodeId: 'held-by-older-and-newer',
          workspaceId: older,
          updatedBy: ada,
        },
        {
          nodeId: 'held-nowhere',
          workspaceId: foundingWorkspaceId,
          updatedBy: ada,
        },
        {
          nodeId: 'held-where-no-member',
          workspaceId: foundingWorkspaceId,
          updatedBy: grace,
        },
        {
          nodeId: 'no-membership',
          workspaceId: foundingWorkspaceId,
          updatedBy: nobody,
        },
      ]);
    });

    it('places each orphan by the same rule, keeping a kept one kept', async () => {
      expect(await deployment!.orphans()).toEqual([
        {
          nodeId: 'first-joined',
          workspaceId: newer,
          updatedBy: linus,
          title: 'Linus',
          kept: true,
        },
        ...placedOrphans,
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'the migration that merges the overlays several people wrote',
  () => {
    let deployment: DeploymentBeforeOverlayWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await OverlayUpgrade.of('dash_test_overlay_merge');
      await PersonalOverlayDeployments.storeSeveralPerNode(deployment!);
      await deployment!.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('keeps the latest overlay whole, breaking a tie by the person', async () => {
      expect(await deployment!.overlays()).toEqual([
        {
          nodeId: 'newer-wins',
          workspaceId: foundingWorkspaceId,
          updatedBy: grace,
        },
        { nodeId: 'tied', workspaceId: foundingWorkspaceId, updatedBy: ada },
        {
          nodeId: 'two-workspaces',
          workspaceId: foundingWorkspaceId,
          updatedBy: ada,
        },
        { nodeId: 'two-workspaces', workspaceId: newer, updatedBy: linus },
      ]);
      expect(
        await deployment!.rows(
          `select priority, due_date as "dueDate" from objective_overlay where node_id = 'newer-wins'`,
        ),
      ).toEqual([{ priority: null, dueDate: null }]);
    });

    it('keeps the orphan with the latest activity, a kept one first on a tie', async () => {
      expect(await deployment!.orphans()).toEqual(
        [
          ['kept-later', ada, true],
          ['orphaned-later', grace, false],
          ['tied-kept', grace, true],
          ['tied-unkept', ada, false],
        ].map(([nodeId, updatedBy, kept]) => ({
          nodeId,
          workspaceId: foundingWorkspaceId,
          updatedBy,
          title: nodeId,
          kept,
        })),
      );
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'the migration on a deployment with no workspace',
  () => {
    let deployment: DeploymentBeforeOverlayWorkspaces | undefined;
    let empty: DeploymentBeforeOverlayWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await OverlayUpgrade.of('dash_test_overlay_founding');
      await deployment!.addPerson(ada);
      await deployment!.addPerson(grace);
      await deployment!.addOverlay({ userId: ada, nodeId: 'mine' });
      await deployment!.upgrade();
      empty = await OverlayUpgrade.of('dash_test_overlay_empty');
      await empty!.addPerson(ada);
      await empty!.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
      await empty?.database.close();
    });

    it('founds Good Ground Collective with its members when there is an overlay to place', async () => {
      expect(
        await deployment!.rows(
          'select workspace.id, name, count(*)::int as members from workspace inner join workspace_member on workspace_id = workspace.id group by workspace.id, name',
        ),
      ).toEqual([
        {
          id: foundingWorkspaceId,
          name: 'Good Ground Collective',
          members: 2,
        },
      ]);
      expect(await deployment!.overlays()).toEqual([
        { nodeId: 'mine', workspaceId: foundingWorkspaceId, updatedBy: ada },
      ]);
    });

    it('creates no workspace when there is nothing to place', async () => {
      expect(await empty!.rows('select id from workspace')).toEqual([]);
    });
  },
);
