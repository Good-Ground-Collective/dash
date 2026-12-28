import {
  githubCheckRollupTable,
  githubCheckTable,
  githubWorkflowRunTable,
} from '#src/github-feed/repositories/github-records/github-check-records-table.ts';
import {
  githubAssignmentTable,
  githubIssueTable,
  githubPullRequestTable,
  githubReleaseTable,
  githubRepoTable,
  githubReviewBotReviewTable,
  githubReviewRequestTable,
  githubSyncTable,
} from '#src/github-feed/repositories/github-records/github-records-table.ts';
import { majorBreakDecisionTable } from '#src/github-feed/repositories/major-break-decisions/major-break-decisions-table.ts';
import { githubPullReviewSubmissionTable } from '#src/github-feed/repositories/pull-review-submissions/pull-review-submissions-table.ts';
import { githubConnectionReviewBotsTable } from '#src/github-feed/repositories/review-bots/review-bots-table.ts';
import { githubSyncRequestTable } from '#src/github-feed/repositories/sync-requests/sync-requests-table.ts';
import { ticketLinkRuleTable } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rules-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import type { RequestScopedTable } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

const at = new Date('2026-11-26T12:00:00Z');
const url = 'https://github.com/acme/app';

export const githubFeedFixtures = {
  github_assignment: {
    table: githubAssignmentTable,
    row: ({ connectionId }) => ({
      connectionId,
      subjectNodeId: 'PR_1',
      subjectKind: 'pull_request',
      login: 'ada',
      role: 'assignee',
      syncedAt: at,
    }),
    change: { login: 'rewritten' },
  },
  github_check: {
    table: githubCheckTable,
    row: ({ connectionId }) => ({
      connectionId,
      subjectNodeId: 'PR_1',
      subjectKind: 'pull_request',
      name: 'ci',
      headSha: 'abc',
      kind: 'check_run',
      state: 'success',
      syncedAt: at,
    }),
    change: { headSha: 'rewritten' },
  },
  github_check_rollup: {
    table: githubCheckRollupTable,
    row: ({ connectionId }) => ({
      connectionId,
      pullRequestNodeId: 'PR_1',
      headSha: 'abc',
      state: 'success',
      successCount: 1,
      failureCount: 0,
      pendingCount: 0,
      syncedAt: at,
    }),
    change: { headSha: 'rewritten' },
  },
  github_connection_review_bots: {
    table: githubConnectionReviewBotsTable,
    row: ({ connectionId }) => ({ connectionId, logins: ['bot'] }),
    change: { logins: ['rewritten'] },
  },
  github_issue: {
    table: githubIssueTable,
    row: ({ connectionId }) => ({
      connectionId,
      nodeId: 'I_1',
      repositoryNodeId: 'R_1',
      number: 1,
      title: 'An issue',
      url,
      updatedAt: at,
      syncedAt: at,
    }),
    change: { title: 'rewritten' },
  },
  github_pull_request: {
    table: githubPullRequestTable,
    row: ({ connectionId }) => ({
      connectionId,
      nodeId: 'PR_1',
      repositoryNodeId: 'R_1',
      number: 1,
      title: 'A pull request',
      url,
      state: 'open',
      draft: false,
      mergeable: 'unknown',
      headRef: 'feature',
      headSha: 'abc',
      createdAt: at,
      updatedAt: at,
      syncedAt: at,
    }),
    change: { title: 'rewritten' },
  },
  github_pull_review_submission: {
    table: githubPullReviewSubmissionTable,
    row: ({ workspaceId, userId, connectionId }) => ({
      workspaceId,
      userId,
      connectionId,
      idempotencyKey: connectionId,
      pullRequestNodeId: 'PR_1',
      connectionKind: 'guest',
      repository: 'acme/app',
      number: 1,
      event: 'COMMENT',
      commitId: 'abc',
      postedAs: 'ada',
    }),
    change: { postedAs: 'rewritten' },
  },
  github_release: {
    table: githubReleaseTable,
    row: ({ connectionId }) => ({
      connectionId,
      nodeId: 'RE_1',
      repositoryNodeId: 'R_1',
      tagName: 'v1',
      url,
      prerelease: false,
      publishedAt: at,
      syncedAt: at,
    }),
    change: { tagName: 'rewritten' },
  },
  github_repo: {
    table: githubRepoTable,
    row: ({ connectionId }) => ({
      connectionId,
      nodeId: 'R_1',
      fullName: 'acme/app',
      url,
      archived: false,
      syncedAt: at,
    }),
    change: { fullName: 'rewritten' },
  },
  github_review_bot_review: {
    table: githubReviewBotReviewTable,
    row: ({ connectionId }) => ({
      connectionId,
      pullRequestNodeId: 'PR_1',
      reviewerLogin: 'bot',
      headSha: 'abc',
      state: 'approved',
      submittedAt: at,
      syncedAt: at,
    }),
    change: { headSha: 'rewritten' },
  },
  github_review_request: {
    table: githubReviewRequestTable,
    row: ({ connectionId }) => ({
      connectionId,
      pullRequestNodeId: 'PR_1',
      reviewerKind: 'user',
      reviewer: 'ada',
      syncedAt: at,
    }),
    change: { reviewer: 'rewritten' },
  },
  github_sync: {
    table: githubSyncTable,
    row: ({ connectionId }) => ({ connectionId, lastAttemptedAt: at }),
    change: { lastError: 'rewritten' },
  },
  github_sync_request: {
    table: githubSyncRequestTable,
    row: ({ connectionId }) => ({ connectionId, requestedAt: at }),
    change: { requestedAt: new Date('2026-11-27T12:00:00Z') },
  },
  github_workflow_run: {
    table: githubWorkflowRunTable,
    row: ({ connectionId }) => ({
      connectionId,
      nodeId: 'WR_1',
      repositoryNodeId: 'R_1',
      workflowName: 'ci',
      runNumber: 1,
      branch: 'main',
      headSha: 'abc',
      event: 'push',
      conclusion: 'failure',
      url,
      updatedAt: at,
      syncedAt: at,
    }),
    change: { workflowName: 'rewritten' },
  },
  major_break_decision: {
    table: majorBreakDecisionTable,
    row: ({ userId, connectionId }) => ({
      userId,
      connectionId,
      repository: 'acme/app',
      workflow: 'ci',
      branch: 'main',
      runNumber: 1,
      runUrl: url,
      outcome: 'not_raised',
      reason: 'no_rule',
    }),
    change: { branch: 'rewritten' },
  },
  ticket_link_rule: {
    table: ticketLinkRuleTable,
    row: ({ connectionId }) => ({
      connectionId,
      prefix: 'ABC',
      urlTemplate: 'https://tickets.example.com/{number}',
    }),
    change: { prefix: 'XYZ' },
  },
} satisfies Partial<Record<RequestScopedTable, RequestScopedFixture>>;
