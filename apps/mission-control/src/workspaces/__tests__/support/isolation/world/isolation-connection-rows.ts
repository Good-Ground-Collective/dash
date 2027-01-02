import {
  cyId,
  type IsolationSide,
} from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

const at = '2026-01-01T00:00:00Z';
const stale = '2026-12-01T00:00:00Z';

/** One side's connections, what was synced through them, and what people said about it. */
export class IsolationConnectionRows {
  static statements(side: IsolationSide): string[] {
    return [
      ...IsolationConnectionRows.connections(side),
      ...IsolationConnectionRows.objectives(side),
      ...IsolationConnectionRows.github(side),
      ...IsolationConnectionRows.mentions(side),
    ];
  }

  private static connections(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    const account = (number: number, provider: string) => ({
      id: side.id(number),
      provider,
      accountExternalId: `account-${marker}-${number}`,
      accountLogin: `${marker}-org`,
      accountKind: 'organization',
      accountUrl: `https://example.com/${marker}`,
      connectedBy: ownerId,
      workspaceId,
    });
    return [
      rows.insert('connection', {
        ...account(20, 'github'),
        kind: 'owned',
        installationId: `${side.tag === 'a' ? 1111 : 2222}`,
        settingsUrl: `https://example.com/${marker}/settings`,
        repositorySelection: 'all',
      }),
      rows.insert('connection', { ...account(24, 'jira'), kind: 'guest' }),
      rows.insert('connection', { ...account(26, 'github'), kind: 'guest' }),
      rows.insert('connection', {
        ...account(27, 'github'),
        kind: 'owned',
        installationId: `${side.tag === 'a' ? 3333 : 4444}`,
        settingsUrl: `https://example.com/${marker}/cy`,
        repositorySelection: 'all',
        connectedBy: cyId,
      }),
      ...IsolationConnectionRows.credentials(side),
      ...IsolationConnectionRows.follows(side),
    ];
  }

  private static credentials(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    const through = { connectionId: side.id(26), connectedBy: ownerId };
    return [
      rows.insert('connection_github_guest_credential', {
        ...through,
        organization: `${marker}-org`,
        viewerLogin: `${marker}-hub`,
        sealedToken: 'sealed',
        lastFour: 'AAAA',
        workspaceId,
      }),
      rows.insert('connection_jira_credential', {
        connectionId: side.id(24),
        connectedBy: ownerId,
        site: marker,
        email: `${marker}@example.com`,
        sealedToken: 'sealed',
        lastFour: 'AAAA',
        workspaceId,
      }),
      rows.insert('jira_app_connection', {
        site: marker,
        cloudId: `cloud-${marker}`,
        connectedBy: ownerId,
        connectedAt: at,
        workspaceId,
      }),
      rows.insert('jira_service_account', {
        id: side.id(29),
        site: marker,
        cloudId: `cloud-${marker}`,
        baseUrl: `https://api.atlassian.com/ex/jira/cloud-${marker}`,
        clientId: `${marker}-client`,
        sealedSecret: 'sealed',
        sealedAccessToken: 'sealed',
        accessTokenExpiresAt: at,
        accountId: `${marker}-bot`,
        accountName: `${marker} bot`,
        missingPermissions: '{}',
        checkedAt: at,
        addedBy: ownerId,
        createdAt: at,
        workspaceId,
      }),
    ];
  }

  private static follows(side: IsolationSide): string[] {
    const { rows, marker } = side;
    return [
      rows.insert('connection_github_project_follow', {
        connectionId: side.id(27),
        projectId: `cy-project-${marker}`,
        number: 2,
        title: `${marker} cy board`,
        owner: `${marker}-cyorg`,
      }),
      rows.insert('connection_jira_follow', {
        connectionId: side.id(24),
        issueKey: `${marker.toUpperCase()}-1`,
        summary: `${marker} follow`,
        kind: 'epic',
      }),
      rows.insert('connection_github_project_follow', {
        connectionId: side.id(20),
        projectId: `project-${marker}`,
        number: 1,
        title: `${marker} board`,
        owner: `${marker}-org`,
      }),
      rows.insert('connection_repository', {
        connectionId: side.id(20),
        externalId: 'R_shared',
        fullName: `${marker}-org/store`,
        url: `https://example.com/${marker}`,
        defaultBranch: 'main',
        archived: false,
      }),
    ];
  }

  private static objectives(side: IsolationSide): string[] {
    const { rows, marker, workspaceId } = side;
    const node = { connectionId: side.id(20), syncedAt: at };
    const listed = (nodeId: string) => ({
      ...node,
      nodeId,
      title: `${marker} ${nodeId}`,
      url: `https://github.com/${marker}-org/store/issues/${nodeId === 'E_shared' ? 1 : 2}`,
      state: 'open',
      lastActivityAt: at,
      statusName: `${marker} todo`,
      stage: 'todo',
    });
    return [
      rows.insert('objective_initiative', listed('N_shared')),
      ...['E_shared', `E_${marker}`].flatMap((nodeId) => [
        rows.insert('objective_epic', listed(nodeId)),
        rows.insert('objective_detail', { ...node, nodeId, level: 'epic' }),
        rows.insert('objective_placement', {
          ...node,
          initiativeNodeId: 'N_shared',
          epicNodeId: nodeId,
        }),
        rows.insert('objective_overlay', {
          nodeId,
          workspaceId,
          priority: 'P1',
        }),
      ]),
      rows.insert('objective_ticket', {
        ...listed('T_shared'),
        epicNodeId: 'E_shared',
        position: 1,
      }),
      rows.insert('objective_sync', {
        connectionId: side.id(20),
        lastAttemptedAt: at,
        lastSyncedAt: at,
      }),
      rows.insert('objective_overlay', {
        nodeId: `gone_${marker}`,
        workspaceId,
        priority: 'P2',
      }),
      rows.insert('objective_overlay_orphan', {
        nodeId: `gone_${marker}`,
        workspaceId,
        kind: 'epic',
        title: `${marker} gone`,
        url: `https://example.com/${marker}`,
        orphanedAt: stale,
      }),
    ];
  }

  private static github(side: IsolationSide): string[] {
    const { rows, marker, ownerId } = side;
    const node = { connectionId: side.id(20), syncedAt: at };
    return [
      rows.insert('account', {
        id: side.id(70),
        accountId: `${side.tag === 'a' ? 5111 : 5222}`,
        providerId: 'github',
        userId: ownerId,
      }),
      rows.insert('github_watch_rule', {
        id: side.id(63),
        userId: ownerId,
        repository: `${marker}-org/store`,
        pattern: `${marker}*`,
      }),
      rows.insert('github_connection_review_bots', {
        connectionId: side.id(20),
        logins: `{${marker}-bot}`,
      }),
      rows.insert('github_repo', {
        ...node,
        nodeId: 'R_shared',
        fullName: `${marker}-org/store`,
        url: `https://example.com/${marker}`,
        archived: false,
      }),
      ...IsolationConnectionRows.pulls(side),
      rows.insert('github_sync', {
        connectionId: side.id(20),
        lastAttemptedAt: at,
      }),
      rows.insert('ticket_link_rule', {
        id: side.id(61),
        connectionId: side.id(20),
        prefix: marker.toUpperCase().slice(0, 4),
        urlTemplate: `https://example.com/${marker}/<num>`,
      }),
    ];
  }

  private static pulls(side: IsolationSide): string[] {
    const { rows, marker } = side;
    const node = { connectionId: side.id(20), syncedAt: at };
    return [
      ...['PR_shared', `PR_${marker}`].flatMap((nodeId, index) => [
        rows.insert('github_pull_request', {
          ...node,
          nodeId,
          repositoryNodeId: 'R_shared',
          number: index + 1,
          title: `${marker} ${nodeId}`,
          url: `https://example.com/${marker}`,
          updatedAt: at,
          state: 'open',
          draft: false,
          mergeable: 'mergeable',
          headRef: `${marker}-branch`,
          headSha: 'abc',
          createdAt: at,
        }),
        ...[`${marker}-hub`, 'cy-hub'].map((reviewer) =>
          rows.insert('github_review_request', {
            ...node,
            pullRequestNodeId: nodeId,
            reviewerKind: 'user',
            reviewer,
          }),
        ),
        rows.insert('review_pick_set', {
          workspaceId: side.workspaceId,
          pullRequestNodeId: nodeId,
          headSha: `${marker}-sha`,
          status: 'empty',
          picks: '[]',
          truncated: false,
          pickedAt: at,
        }),
      ]),
    ];
  }

  private static mentions(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    return [
      { id: side.id(22), userId: ownerId },
      { id: side.id(26), userId: cyId },
    ].flatMap((mention) => [
      rows.insert('mention', {
        ...mention,
        connectionId: side.id(20),
        provider: 'github',
        externalId: `IC-${mention.id}`,
        url: `https://example.com/${marker}`,
        kind: 'comment',
        authorHandle: `${marker}-grace`,
        authorName: `${marker} Grace`,
        text: `${marker} mention`,
        subject: `${marker} issue`,
        mentionedAt: new Date().toISOString(),
        workspaceId,
      }),
      rows.insert('mention_verdict', {
        mentionId: mention.id,
        outcome: 'classified',
        actionableProbability: 0,
        urgency: 1,
        urgencyScore: 0,
        model: `${marker}-model`,
        decidedAt: at,
      }),
    ]);
  }
}
