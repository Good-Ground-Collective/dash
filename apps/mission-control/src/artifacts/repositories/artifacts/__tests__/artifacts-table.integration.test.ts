import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { DeploymentBeforeArtifactWorkspaces } from '#src/artifacts/__tests__/support/workspaces/deployment-before-artifact-workspaces.ts';

const databaseUrl = inject('databaseUrl');
const firstWorkspace = 'f1000000-0000-4000-8000-0000000000a1';
const secondWorkspace = 'f1000000-0000-4000-8000-0000000000b1';

describe.skipIf(databaseUrl === null)('giving artifacts a workspace', () => {
  let deployment: DeploymentBeforeArtifactWorkspaces | undefined;
  let before: unknown[] = [];

  beforeAll(async () => {
    deployment = await DeploymentBeforeArtifactWorkspaces.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_artifact_workspaces',
      workspaceIds: [firstWorkspace, secondWorkspace],
    });
    await deployment.addPublisher({
      name: 'first',
      workspaceId: firstWorkspace,
    });
    await deployment.addPublisher({
      name: 'second',
      workspaceId: secondWorkspace,
    });
    const revoked = await deployment.addPublisher({
      name: 'revoked',
      workspaceId: secondWorkspace,
    });
    await deployment.revokeKeys(revoked);
    const removed = await deployment.addPublisher({
      name: 'removed',
      workspaceId: firstWorkspace,
    });
    await deployment.removeAccount(removed);
    before = await deployment.rowCounts();

    await deployment.upgrade();
  }, 60_000);

  afterAll(async () => {
    await deployment?.database.close();
  });

  it('puts each artifact in its publisher’s workspace, a publisher with no API key left included', async () => {
    await expect(deployment?.artifacts()).resolves.toEqual([
      { title: 'first', workspaceId: firstWorkspace },
      { title: 'revoked', workspaceId: secondWorkspace },
      { title: 'second', workspaceId: secondWorkspace },
    ]);
  });

  it('deletes nothing', async () => {
    await expect(deployment?.rowCounts()).resolves.toEqual(before);
  });
});

describe.skipIf(databaseUrl === null)(
  'giving artifacts a workspace when there are none',
  () => {
    let deployment: DeploymentBeforeArtifactWorkspaces | undefined;

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('upgrades', async () => {
      deployment = await DeploymentBeforeArtifactWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_artifact_workspaces_empty',
        workspaceIds: [],
      });

      await deployment.upgrade();

      await expect(deployment.artifacts()).resolves.toEqual([]);
    }, 60_000);
  },
);
