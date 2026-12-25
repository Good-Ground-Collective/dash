import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  credentialWorkspaces,
  DeploymentBeforeCredentialWorkspaces,
} from '#src/connections/__tests__/support/workspaces/deployment-before-credential-workspaces.ts';

const databaseUrl = inject('databaseUrl');
const { first, second } = credentialWorkspaces;
const added = '2026-01-01T00:00:00Z';
const unusedId = DeploymentBeforeCredentialWorkspaces.connectionId('901');

const tokens = [
  ['101', first, 'acme-widgets'],
  ['102', first, 'acme-widgets'],
  ['201', second, 'acme-widgets'],
] as const;

const upgraded = tokens.map(([label, workspaceId]) => ({
  connectionId: DeploymentBeforeCredentialWorkspaces.connectionId(label),
  workspaceId,
}));

describe.skipIf(databaseUrl === null)('giving guest tokens a workspace', () => {
  let deployment: DeploymentBeforeCredentialWorkspaces | undefined;

  beforeAll(async () => {
    deployment = await DeploymentBeforeCredentialWorkspaces.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_guest_token_workspaces',
      workspaces: [first, second],
    });
    for (const [label, workspaceId, organization] of tokens) {
      await deployment.addGuestToken({
        id: DeploymentBeforeCredentialWorkspaces.connectionId(label),
        workspaceId,
        organization,
        expiresAt: null,
        createdAt: added,
      });
    }
    await deployment.addConnection({
      id: unusedId,
      workspaceId: first,
      provider: 'github',
      createdAt: added,
    });
    await deployment.upgrade();
  }, 60_000);

  afterAll(async () => {
    await deployment?.database.close();
  });

  it('keeps the tokens two people of a workspace hold for one organization, each in the workspace of its connection', async () => {
    await expect(
      deployment?.rows(
        'select connection_id as "connectionId", workspace_id as "workspaceId" from connection_github_guest_credential order by connection_id',
      ),
    ).resolves.toEqual(upgraded);
  });

  it('keeps every connection', async () => {
    await expect(
      deployment?.rows('select id from connection order by id'),
    ).resolves.toEqual(
      [...upgraded.map(({ connectionId }) => connectionId), unusedId].map(
        (id) => ({ id }),
      ),
    );
  });

  it('refuses a credential naming another workspace than its connection', async () => {
    await expect(
      deployment?.insertGuestToken({
        connectionId: unusedId,
        workspaceId: second,
      }),
    ).rejects.toMatchObject({
      cause: {
        code: '23503',
        constraint:
          'connection_github_guest_credential_connection_workspace_fk',
      },
    });
  });
});

describe.skipIf(databaseUrl === null)(
  'giving guest tokens a workspace where there is none',
  () => {
    let deployment: DeploymentBeforeCredentialWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeCredentialWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_credential_workspaces_none',
        workspaces: [],
      });
      await deployment.upgrade();
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('upgrades and requires a workspace on both credential tables', async () => {
      await expect(
        deployment?.rows(
          `select table_name as "table", is_nullable as "nullable" from information_schema.columns where column_name = 'workspace_id' and table_name in ('connection_github_guest_credential', 'connection_jira_credential') order by 1`,
        ),
      ).resolves.toEqual([
        { table: 'connection_github_guest_credential', nullable: 'NO' },
        { table: 'connection_jira_credential', nullable: 'NO' },
      ]);
    });
  },
);
