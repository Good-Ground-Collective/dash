import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** A seeded workspace’s connection, its credentials and what was asked about it. */
export class SeededConnectionData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededConnectionData.credentials(rows),
      ...SeededConnectionData.follows(rows),
    ];
  }

  private static credentials(rows: SeededRows): string[] {
    const { workspaceId, ownerId, tag } = rows;
    const connectionId = rows.id(20);
    const through = { connection_id: connectionId };
    return [
      rows.insert('connection', {
        id: connectionId,
        provider: 'github',
        kind: 'guest',
        account_external_id: `account-${tag}`,
        account_login: 'acme',
        account_kind: 'organization',
        account_url: 'https://example.com',
        connected_by: ownerId,
        workspace_id: workspaceId,
      }),
      rows.insert('connection_github_guest_credential', {
        ...through,
        connected_by: ownerId,
        organization: 'acme',
        viewer_login: 'ada',
        sealed_token: 'sealed',
        last_four: 'AAAA',
        workspace_id: workspaceId,
      }),
      rows.insert('connection_jira_credential', {
        ...through,
        connected_by: ownerId,
        site: 'acme',
        email: 'ada@example.com',
        sealed_token: 'sealed',
        last_four: 'AAAA',
        workspace_id: workspaceId,
      }),
      rows.insert('install_request', {
        user_id: ownerId,
        provider: 'github',
        account_external_id: `account-${tag}`,
        workspace_id: workspaceId,
      }),
    ];
  }

  private static follows(rows: SeededRows): string[] {
    const connectionId = rows.id(20);
    const through = { connection_id: connectionId };
    return [
      rows.insert('connection_github_project_follow', {
        ...through,
        project_id: 'P',
        number: 1,
        title: 'Board',
        owner: 'acme',
      }),
      rows.insert('connection_jira_follow', {
        ...through,
        issue_key: 'ACME-1',
        summary: 'Follow',
        kind: 'epic',
      }),
      rows.insert('connection_projects_token', {
        ...through,
        sealed_token: 'sealed',
        last_four: 'AAAA',
        scopes: '{}',
      }),
      rows.insert('connection_rate_limit_pause', {
        ...through,
        paused_until: '2026-01-01T00:00:00Z',
      }),
      rows.insert('connection_repository', {
        ...through,
        external_id: 'R',
        full_name: 'acme/store',
        url: 'https://example.com',
        default_branch: 'main',
        archived: false,
      }),
    ];
  }
}
