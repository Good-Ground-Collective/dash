import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  credentialWorkspaces,
  DeploymentBeforeCredentialWorkspaces,
} from '#src/connections/__tests__/support/workspaces/deployment-before-credential-workspaces.ts';

const databaseUrl = inject('databaseUrl');
const { first, second } = credentialWorkspaces;
const earlier = '2026-01-01T00:00:00Z';
const later = '2026-02-01T00:00:00Z';
const acme = 'acme.atlassian.net';

const sites = [
  ['101', first, acme, 'dev@example.com', later],
  ['102', first, acme, 'dev@example.com', earlier],
  ['202', first, acme, 'ops@example.com', earlier],
  ['201', first, acme, 'ops@example.com', earlier],
  ['301', first, 'other.atlassian.net', 'dev@example.com', later],
  ['401', second, acme, 'dev@example.com', later],
] as const;

const kept = ['102', '201', '301', '401'];

describe.skipIf(databaseUrl === null)('giving Jira sites a workspace', () => {
  let deployment: DeploymentBeforeCredentialWorkspaces | undefined;

  beforeAll(async () => {
    deployment = await DeploymentBeforeCredentialWorkspaces.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_jira_site_workspaces',
      workspaces: [first, second],
    });
    for (const [label, workspaceId, site, email, createdAt] of sites) {
      await deployment.addJiraSite({
        id: DeploymentBeforeCredentialWorkspaces.connectionId(label),
        workspaceId,
        site,
        email,
        createdAt,
      });
    }
    await deployment.upgrade();
  }, 60_000);

  afterAll(async () => {
    await deployment?.database.close();
  });

  it('keeps one of each site and email in each workspace, the oldest and then the lowest id', async () => {
    await expect(
      deployment?.rows(
        'select connection_id as "connectionId", workspace_id as "workspaceId" from connection_jira_credential order by connection_id',
      ),
    ).resolves.toEqual(
      kept.map((label) => ({
        connectionId: DeploymentBeforeCredentialWorkspaces.connectionId(label),
        workspaceId: label === '401' ? second : first,
      })),
    );
  });

  it('deletes the connections of the sites it drops, with what they followed', async () => {
    const rows = kept.map((label) => ({
      id: DeploymentBeforeCredentialWorkspaces.connectionId(label),
    }));

    await expect(
      deployment?.rows('select id from connection order by id'),
    ).resolves.toEqual(rows);
    await expect(
      deployment?.rows(
        'select connection_id as "id" from connection_jira_follow order by 1',
      ),
    ).resolves.toEqual(rows);
  });
});
