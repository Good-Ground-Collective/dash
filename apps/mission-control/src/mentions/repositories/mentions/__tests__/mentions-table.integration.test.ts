import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { DeploymentBeforeMentionWorkspaces } from '#src/mentions/__tests__/support/workspaces/deployment-before-mention-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const older = 'f0000000-0000-4000-8000-00000000000b';
const newer = 'f0000000-0000-4000-8000-00000000000a';
const added = '2026-01-01T00:00:00Z';
const later = '2026-02-01T00:00:00Z';

const branches = [
  {
    case: 'the founding workspace, though another is older',
    name: 'dash_test_mention_workspaces_founding',
    workspaces: [
      { id: older, createdAt: added },
      { id: foundingWorkspaceId, createdAt: later },
    ],
    expected: foundingWorkspaceId,
    connected: older,
  },
  {
    case: 'the oldest workspace without the founding one',
    name: 'dash_test_mention_workspaces_oldest',
    workspaces: [
      { id: newer, createdAt: later },
      { id: older, createdAt: added },
    ],
    expected: older,
    connected: newer,
  },
];

describe.skipIf(databaseUrl === null).each(branches)(
  'giving mentions a workspace',
  ({ name, workspaces, expected, connected, case: chosen }) => {
    let deployment: DeploymentBeforeMentionWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeMentionWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name,
        workspaces,
      });
      await deployment.addConnectedMention({ workspaceId: connected });
      await deployment.addMention({
        externalId: 'unconnected',
        connectionId: null,
      });
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it(`keeps every mention, one with a connection in its workspace and one without in ${chosen}`, async () => {
      await expect(deployment?.mentions()).resolves.toEqual([
        { externalId: 'connected', workspaceId: connected },
        { externalId: 'unconnected', workspaceId: expected },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'giving mentions a workspace without any workspace',
  () => {
    const opened: DeploymentBeforeMentionWorkspaces[] = [];

    async function withoutWorkspaces(name: string) {
      const deployment = await DeploymentBeforeMentionWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name,
        workspaces: [],
      });
      opened.push(deployment);
      return deployment;
    }

    afterAll(async () => {
      await Promise.all(opened.map(async ({ database }) => database.close()));
    });

    it('stops the upgrade with the mention still there', async () => {
      const deployment = await withoutWorkspaces(
        'dash_test_mention_workspaces_none',
      );
      await deployment.addMention({
        externalId: 'unconnected',
        connectionId: null,
      });

      await expect(deployment.upgrade()).rejects.toMatchObject({
        cause: { code: '23502', column: 'workspace_id' },
      });
      await expect(
        deployment.rows('select external_id as "externalId" from mention'),
      ).resolves.toEqual([{ externalId: 'unconnected' }]);
    }, 60_000);

    it('upgrades a database that holds no mention', async () => {
      const deployment = await withoutWorkspaces(
        'dash_test_mention_workspaces_empty',
      );

      await deployment.upgrade();

      await expect(
        deployment.rows('select workspace_id as "workspaceId" from mention'),
      ).resolves.toEqual([]);
    }, 60_000);
  },
);
