import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** A seeded workspace’s connection, its credentials and what was asked about it. */
export class SeededConnectionData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededConnectionData.credentials(rows),
      ...SeededConnectionData.serviceAccounts(rows),
      ...SeededConnectionData.follows(rows),
    ];
  }

  private static credentials(rows: SeededRows): string[] {
    const { workspaceId, ownerId, tag } = rows;
    const connectionId = rows.id(20);
    const through = { connectionId: connectionId };
    return [
      rows.insert('connection', {
        id: connectionId,
        provider: 'github',
        kind: 'guest',
        accountExternalId: `account-${tag}`,
        accountLogin: 'acme',
        accountKind: 'organization',
        accountUrl: 'https://example.com',
        connectedBy: ownerId,
        workspaceId: workspaceId,
      }),
      rows.insert('connection_github_guest_credential', {
        ...through,
        connectedBy: ownerId,
        organization: 'acme',
        viewerLogin: 'ada',
        sealedToken: 'sealed',
        lastFour: 'AAAA',
        workspaceId: workspaceId,
      }),
      rows.insert('connection_jira_credential', {
        ...through,
        connectedBy: ownerId,
        site: 'acme',
        email: 'ada@example.com',
        sealedToken: 'sealed',
        lastFour: 'AAAA',
        workspaceId: workspaceId,
      }),
      rows.insert('jira_site_webhook', {
        id: rows.id(21),
        site: 'acme',
        sealedSecret: 'sealed',
        registeredBy: connectionId,
        workspaceId: workspaceId,
      }),
      rows.insert('install_request', {
        userId: ownerId,
        provider: 'github',
        accountExternalId: `account-${tag}`,
        workspaceId: workspaceId,
      }),
    ];
  }

  private static serviceAccounts(rows: SeededRows): string[] {
    const { workspaceId, ownerId } = rows;
    return [
      rows.insert('jira_app_connection', {
        site: 'acme',
        cloudId: 'cloud',
        connectedBy: ownerId,
        connectedAt: '2026-01-01T00:00:00Z',
        workspaceId: workspaceId,
      }),
      rows.insert('jira_service_account', {
        id: rows.id(29),
        site: 'acme',
        cloudId: 'cloud',
        baseUrl: 'https://api.atlassian.com/ex/jira/cloud',
        clientId: 'client',
        sealedSecret: 'sealed',
        sealedAccessToken: 'sealed',
        accessTokenExpiresAt: '2026-01-01T00:00:00Z',
        accountId: 'bot',
        accountName: 'Bot',
        missingPermissions: '{}',
        checkedAt: '2026-01-01T00:00:00Z',
        addedBy: ownerId,
        createdAt: '2026-01-01T00:00:00Z',
        workspaceId: workspaceId,
      }),
    ];
  }

  private static follows(rows: SeededRows): string[] {
    const connectionId = rows.id(20);
    const through = { connectionId: connectionId };
    return [
      rows.insert('connection_github_project_follow', {
        ...through,
        projectId: 'P',
        number: 1,
        title: 'Board',
        owner: 'acme',
      }),
      rows.insert('connection_jira_follow', {
        ...through,
        issueKey: 'ACME-1',
        summary: 'Follow',
        kind: 'epic',
      }),
      rows.insert('connection_projects_token', {
        ...through,
        sealedToken: 'sealed',
        lastFour: 'AAAA',
        scopes: '{}',
      }),
      rows.insert('connection_rate_limit_pause', {
        ...through,
        pausedUntil: '2026-01-01T00:00:00Z',
      }),
      rows.insert('connection_repository', {
        ...through,
        externalId: 'R',
        fullName: 'acme/store',
        url: 'https://example.com',
        defaultBranch: 'main',
        archived: false,
      }),
    ];
  }
}
