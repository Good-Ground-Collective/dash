import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** What a seeded workspace’s connection synced from GitHub and raised from it. */
export class SeededGithubData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededGithubData.checks(rows),
      ...SeededGithubData.listed(rows),
      ...SeededGithubData.reviews(rows),
      ...SeededGithubData.picks(rows),
      ...SeededGithubData.mentions(rows),
    ];
  }

  private static checks(rows: SeededRows): string[] {
    const through = { connectionId: rows.id(20) };
    const at = '2026-01-01T00:00:00Z';
    const node = { ...through, syncedAt: at };
    const pull = { pullRequestNodeId: 'PR', headSha: 'abc' };
    return [
      rows.insert('github_assignment', {
        ...node,
        subjectNodeId: 'I',
        subjectKind: 'issue',
        login: 'ada',
        role: 'assignee',
      }),
      rows.insert('github_check', {
        ...node,
        subjectNodeId: 'PR',
        subjectKind: 'pull_request',
        name: 'test',
        headSha: 'abc',
        kind: 'check_run',
        state: 'success',
      }),
      rows.insert('github_check_rollup', {
        ...node,
        ...pull,
        state: 'success',
        successCount: 1,
        failureCount: 0,
        pendingCount: 0,
      }),
      rows.insert('github_connection_review_bots', {
        ...through,
        logins: '{}',
      }),
    ];
  }

  private static listed(rows: SeededRows): string[] {
    const { workspaceId, ownerId, tag } = rows;
    const through = { connectionId: rows.id(20) };
    const at = '2026-01-01T00:00:00Z';
    const node = { ...through, syncedAt: at };
    const listed = {
      ...node,
      repositoryNodeId: 'R',
      number: 1,
      title: 'Title',
      url: 'https://example.com',
      updatedAt: at,
    };
    return [
      rows.insert('github_issue', { ...listed, nodeId: 'I' }),
      rows.insert('github_pull_request', {
        ...listed,
        nodeId: 'PR',
        state: 'open',
        draft: false,
        mergeable: 'mergeable',
        headRef: 'feature',
        headSha: 'abc',
        createdAt: at,
      }),
      rows.insert('github_pull_review_submission', {
        ...through,
        userId: ownerId,
        idempotencyKey: rows.id(21),
        pullRequestNodeId: 'PR',
        connectionKind: 'guest',
        repository: 'acme/store',
        number: 1,
        event: 'COMMENT',
        commitId: 'abc',
        postedAs: 'ada',
        workspaceId: workspaceId,
      }),
      rows.insert('github_release', {
        ...node,
        nodeId: 'RL',
        repositoryNodeId: 'R',
        tagName: `v1-${tag}`,
        url: 'https://example.com',
        prerelease: false,
        publishedAt: at,
      }),
    ];
  }

  private static picks(rows: SeededRows): string[] {
    const { workspaceId, ownerId } = rows;
    return [
      rows.insert('review_pick_set', {
        workspaceId: workspaceId,
        pullRequestNodeId: 'PR',
        headSha: 'abc',
        status: 'empty',
        picks: '[]',
        truncated: false,
        pickedAt: '2026-01-01T00:00:00Z',
      }),
      rows.insert('review_pick_trigger', {
        userId: ownerId,
        workspaceId: workspaceId,
        pullRequestNodeId: 'PR',
      }),
    ];
  }

  private static reviews(rows: SeededRows): string[] {
    const through = { connectionId: rows.id(20) };
    const at = '2026-01-01T00:00:00Z';
    const node = { ...through, syncedAt: at };
    const pull = { pullRequestNodeId: 'PR', headSha: 'abc' };
    return [
      rows.insert('github_repo', {
        ...node,
        nodeId: 'R',
        fullName: 'acme/store',
        url: 'https://example.com',
        archived: false,
      }),
      rows.insert('github_review_bot_review', {
        ...node,
        ...pull,
        state: 'approved',
        submittedAt: at,
        reviewerLogin: 'bot',
      }),
      rows.insert('github_review_request', {
        ...node,
        pullRequestNodeId: 'PR',
        reviewerKind: 'user',
        reviewer: 'ada',
      }),
      rows.insert('github_sync', { ...through, lastAttemptedAt: at }),
      rows.insert('github_sync_request', { ...through, requestedAt: at }),
      rows.insert('github_workflow_run', {
        ...node,
        nodeId: 'W',
        repositoryNodeId: 'R',
        workflowName: 'ci',
        runNumber: 1,
        branch: 'main',
        headSha: 'abc',
        event: 'push',
        conclusion: 'success',
        url: 'https://example.com',
        updatedAt: at,
      }),
    ];
  }

  private static mentions(rows: SeededRows): string[] {
    const { workspaceId, ownerId } = rows;
    const through = { connectionId: rows.id(20) };
    const at = '2026-01-01T00:00:00Z';
    return [
      rows.insert('major_break_decision', {
        ...through,
        userId: ownerId,
        repository: 'acme/store',
        workflow: 'ci',
        branch: 'main',
        runNumber: 1,
        runUrl: 'https://example.com',
        outcome: 'not_raised',
        reason: 'no_rule',
      }),
      rows.insert('mention_sync', { ...through, lastAttemptedAt: at }),
      rows.insert('ticket_link_rule', {
        ...through,
        prefix: 'ACME',
        urlTemplate: 'https://example.com',
      }),
      rows.insert('mention', {
        ...through,
        id: rows.id(22),
        userId: ownerId,
        provider: 'github',
        externalId: 'IC',
        url: 'https://example.com',
        kind: 'comment',
        authorHandle: 'grace',
        authorName: 'Grace',
        text: 'Look',
        subject: 'Issue',
        mentionedAt: at,
        workspaceId: workspaceId,
      }),
      rows.insert('mention_verdict', {
        mentionId: rows.id(22),
        outcome: 'unclassified',
        fallbackReason: 'failed',
        decidedAt: at,
      }),
      rows.insert('needs_you_item', {
        ...through,
        workspaceId: rows.workspaceId,
        id: rows.id(23),
        kind: 'major_break',
        ownerUserId: ownerId,
        breakRepository: 'acme/store',
        breakWorkflow: 'ci',
        breakBranch: 'main',
        breakRunNumber: 1,
        breakRunUrl: 'https://example.com',
      }),
    ];
  }
}
