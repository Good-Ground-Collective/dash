import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** What a seeded workspace’s connection synced from GitHub and raised from it. */
export class SeededGithubData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededGithubData.checks(rows),
      ...SeededGithubData.listed(rows),
      ...SeededGithubData.reviews(rows),
      ...SeededGithubData.mentions(rows),
    ];
  }

  private static checks(rows: SeededRows): string[] {
    const through = { connection_id: rows.id(20) };
    const at = '2026-01-01T00:00:00Z';
    const node = { ...through, synced_at: at };
    const pull = { pull_request_node_id: 'PR', head_sha: 'abc' };
    return [
      rows.insert('github_assignment', {
        ...node,
        subject_node_id: 'I',
        subject_kind: 'issue',
        login: 'ada',
        role: 'assignee',
      }),
      rows.insert('github_check', {
        ...node,
        subject_node_id: 'PR',
        subject_kind: 'pull_request',
        name: 'test',
        head_sha: 'abc',
        kind: 'check_run',
        state: 'success',
      }),
      rows.insert('github_check_rollup', {
        ...node,
        ...pull,
        state: 'success',
        success_count: 1,
        failure_count: 0,
        pending_count: 0,
      }),
      rows.insert('github_connection_review_bots', {
        ...through,
        logins: '{}',
      }),
    ];
  }

  private static listed(rows: SeededRows): string[] {
    const { workspaceId, ownerId, tag } = rows;
    const through = { connection_id: rows.id(20) };
    const at = '2026-01-01T00:00:00Z';
    const node = { ...through, synced_at: at };
    const listed = {
      ...node,
      repository_node_id: 'R',
      number: 1,
      title: 'Title',
      url: 'https://example.com',
      updated_at: at,
    };
    return [
      rows.insert('github_issue', { ...listed, node_id: 'I' }),
      rows.insert('github_pull_request', {
        ...listed,
        node_id: 'PR',
        state: 'open',
        draft: false,
        mergeable: 'mergeable',
        head_ref: 'feature',
        head_sha: 'abc',
        created_at: at,
      }),
      rows.insert('github_pull_review_submission', {
        ...through,
        user_id: ownerId,
        idempotency_key: rows.id(21),
        pull_request_node_id: 'PR',
        connection_kind: 'guest',
        repository: 'acme/store',
        number: 1,
        event: 'COMMENT',
        commit_id: 'abc',
        posted_as: 'ada',
        workspace_id: workspaceId,
      }),
      rows.insert('github_release', {
        ...node,
        node_id: 'RL',
        repository_node_id: 'R',
        tag_name: `v1-${tag}`,
        url: 'https://example.com',
        prerelease: false,
        published_at: at,
      }),
    ];
  }

  private static reviews(rows: SeededRows): string[] {
    const through = { connection_id: rows.id(20) };
    const at = '2026-01-01T00:00:00Z';
    const node = { ...through, synced_at: at };
    const pull = { pull_request_node_id: 'PR', head_sha: 'abc' };
    return [
      rows.insert('github_repo', {
        ...node,
        node_id: 'R',
        full_name: 'acme/store',
        url: 'https://example.com',
        archived: false,
      }),
      rows.insert('github_review_bot_review', {
        ...node,
        ...pull,
        state: 'approved',
        submitted_at: at,
        reviewer_login: 'bot',
      }),
      rows.insert('github_review_request', {
        ...node,
        pull_request_node_id: 'PR',
        reviewer_kind: 'user',
        reviewer: 'ada',
      }),
      rows.insert('github_sync', { ...through, last_attempted_at: at }),
      rows.insert('github_sync_request', { ...through, requested_at: at }),
      rows.insert('github_workflow_run', {
        ...node,
        node_id: 'W',
        repository_node_id: 'R',
        workflow_name: 'ci',
        run_number: 1,
        branch: 'main',
        head_sha: 'abc',
        event: 'push',
        conclusion: 'success',
        url: 'https://example.com',
        updated_at: at,
      }),
    ];
  }

  private static mentions(rows: SeededRows): string[] {
    const { workspaceId, ownerId } = rows;
    const through = { connection_id: rows.id(20) };
    const at = '2026-01-01T00:00:00Z';
    return [
      rows.insert('major_break_decision', {
        ...through,
        user_id: ownerId,
        repository: 'acme/store',
        workflow: 'ci',
        branch: 'main',
        run_number: 1,
        run_url: 'https://example.com',
        outcome: 'not_raised',
        reason: 'no_rule',
      }),
      rows.insert('mention_sync', { ...through, last_attempted_at: at }),
      rows.insert('ticket_link_rule', {
        ...through,
        prefix: 'ACME',
        url_template: 'https://example.com',
      }),
      rows.insert('mention', {
        ...through,
        id: rows.id(22),
        user_id: ownerId,
        provider: 'github',
        external_id: 'IC',
        url: 'https://example.com',
        kind: 'comment',
        author_handle: 'grace',
        author_name: 'Grace',
        text: 'Look',
        subject: 'Issue',
        mentioned_at: at,
        workspace_id: workspaceId,
      }),
      rows.insert('mention_verdict', {
        mention_id: rows.id(22),
        outcome: 'unclassified',
        fallback_reason: 'failed',
        decided_at: at,
      }),
      rows.insert('needs_you_item', {
        ...through,
        workspace_id: rows.workspaceId,
        id: rows.id(23),
        kind: 'major_break',
        owner_user_id: ownerId,
        break_repository: 'acme/store',
        break_workflow: 'ci',
        break_branch: 'main',
        break_run_number: 1,
        break_run_url: 'https://example.com',
      }),
    ];
  }
}
