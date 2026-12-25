import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  credentialWorkspaces,
  DeploymentBeforeCredentialWorkspaces,
} from '#src/connections/__tests__/support/workspaces/deployment-before-credential-workspaces.ts';

const databaseUrl = inject('databaseUrl');
const { first, second } = credentialWorkspaces;
const past = '2020-01-01T00:00:00Z';
const future = '2999-01-01T00:00:00Z';
const earlier = '2026-01-01T00:00:00Z';
const later = '2026-02-01T00:00:00Z';

const tokens = [
  ['101', first, 'unexpired-wins', past, earlier],
  ['102', first, 'unexpired-wins', future, later],
  ['201', first, 'never-expiring-wins', past, earlier],
  ['202', first, 'never-expiring-wins', null, later],
  ['302', first, 'oldest-wins', future, later],
  ['303', first, 'oldest-wins', null, earlier],
  ['402', first, 'same-age', null, earlier],
  ['401', first, 'same-age', null, earlier],
  ['501', first, 'all-expired', past, later],
  ['502', first, 'all-expired', past, earlier],
  ['601', second, 'unexpired-wins', past, earlier],
] as const;

const kept = ['102', '202', '303', '401', '502', '601'];

describe.skipIf(databaseUrl === null)('giving guest tokens a workspace', () => {
  let deployment: DeploymentBeforeCredentialWorkspaces | undefined;

  beforeAll(async () => {
    deployment = await DeploymentBeforeCredentialWorkspaces.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_guest_token_workspaces',
      workspaces: [first, second],
    });
    for (const [
      label,
      workspaceId,
      organization,
      expiresAt,
      createdAt,
    ] of tokens) {
      await deployment.addGuestToken({
        id: DeploymentBeforeCredentialWorkspaces.connectionId(label),
        workspaceId,
        organization,
        expiresAt,
        createdAt,
      });
    }
    await deployment.upgrade();
  }, 60_000);

  afterAll(async () => {
    await deployment?.database.close();
  });

  it('keeps one token of each organization in each workspace, preferring an unexpired one, then the oldest, then the lowest id', async () => {
    await expect(
      deployment?.rows(
        'select connection_id as "connectionId", workspace_id as "workspaceId" from connection_github_guest_credential order by connection_id',
      ),
    ).resolves.toEqual(
      kept.map((label) => ({
        connectionId: DeploymentBeforeCredentialWorkspaces.connectionId(label),
        workspaceId: label === '601' ? second : first,
      })),
    );
  });

  it('deletes the connections of the tokens it drops', async () => {
    await expect(
      deployment?.rows('select id from connection order by id'),
    ).resolves.toEqual(
      kept.map((label) => ({
        id: DeploymentBeforeCredentialWorkspaces.connectionId(label),
      })),
    );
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
