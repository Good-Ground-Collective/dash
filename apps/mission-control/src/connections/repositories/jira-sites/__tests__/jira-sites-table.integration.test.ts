import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  credentialWorkspaces,
  DeploymentBeforeCredentialWorkspaces,
} from '#src/connections/__tests__/support/workspaces/deployment-before-credential-workspaces.ts';

const databaseUrl = inject('databaseUrl');
const { first, second } = credentialWorkspaces;
const added = '2026-01-01T00:00:00Z';
const acme = 'acme.atlassian.net';
const unusedId = DeploymentBeforeCredentialWorkspaces.connectionId('901');

const sites = [
  ['101', first, acme, 'dev@example.com'],
  ['102', first, acme, 'dev@example.com'],
  ['201', second, acme, 'dev@example.com'],
] as const;

const upgraded = sites.map(([label, workspaceId]) => ({
  connectionId: DeploymentBeforeCredentialWorkspaces.connectionId(label),
  workspaceId,
}));

describe.skipIf(databaseUrl === null)('giving Jira sites a workspace', () => {
  let deployment: DeploymentBeforeCredentialWorkspaces | undefined;

  beforeAll(async () => {
    deployment = await DeploymentBeforeCredentialWorkspaces.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_jira_site_workspaces',
      workspaces: [first, second],
    });
    for (const [label, workspaceId, site, email] of sites) {
      await deployment.addJiraSite({
        id: DeploymentBeforeCredentialWorkspaces.connectionId(label),
        workspaceId,
        site,
        email,
        createdAt: added,
      });
    }
    await deployment.addConnection({
      id: unusedId,
      workspaceId: first,
      provider: 'jira',
      createdAt: added,
    });
    await deployment.upgrade();
  }, 60_000);

  afterAll(async () => {
    await deployment?.database.close();
  });

  it('keeps the sites two people of a workspace hold with one email, each in the workspace of its connection', async () => {
    await expect(
      deployment?.rows(
        'select connection_id as "connectionId", workspace_id as "workspaceId" from connection_jira_credential order by connection_id',
      ),
    ).resolves.toEqual(upgraded);
  });

  it('keeps every connection, with what each site followed', async () => {
    const followed = upgraded.map(({ connectionId }) => ({ id: connectionId }));

    await expect(
      deployment?.rows('select id from connection order by id'),
    ).resolves.toEqual([...followed, { id: unusedId }]);
    await expect(
      deployment?.rows(
        'select connection_id as "id" from connection_jira_follow order by 1',
      ),
    ).resolves.toEqual(followed);
  });

  it('refuses a credential naming another workspace than its connection', async () => {
    await expect(
      deployment?.insertJiraCredential({
        connectionId: unusedId,
        workspaceId: second,
      }),
    ).rejects.toMatchObject({
      cause: {
        code: '23503',
        constraint: 'connection_jira_credential_connection_workspace_fk',
      },
    });
  });
});
