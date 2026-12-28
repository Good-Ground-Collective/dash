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

const at = new Date('2026-11-26T12:00:00Z');
const url = 'https://github.com/acme/app';

/** One fixture for each request-scoped table of the github-feed module. */
export const githubFeedFixtures = {
  github_assignment: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubAssignmentTable).values({
        connectionId: rows.connection,
        subjectNodeId: 'PR_1',
        subjectKind: 'pull_request',
        login: 'ada',
        role: 'assignee',
        syncedAt: at,
      }),
  },
  github_check: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubCheckTable).values({
        connectionId: rows.connection,
        subjectNodeId: 'PR_1',
        subjectKind: 'pull_request',
        name: 'ci',
        headSha: 'abc',
        kind: 'check_run',
        state: 'success',
        syncedAt: at,
      }),
  },
  github_check_rollup: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubCheckRollupTable).values({
        connectionId: rows.connection,
        pullRequestNodeId: 'PR_1',
        headSha: 'abc',
        state: 'success',
        successCount: 1,
        failureCount: 0,
        pendingCount: 0,
        syncedAt: at,
      }),
  },
  github_connection_review_bots: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor
        .insert(githubConnectionReviewBotsTable)
        .values({ connectionId: rows.connection, logins: ['bot'] }),
  },
  github_issue: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubIssueTable).values({
        connectionId: rows.connection,
        nodeId: 'I_1',
        repositoryNodeId: 'R_1',
        number: 1,
        title: 'An issue',
        url,
        updatedAt: at,
        syncedAt: at,
      }),
  },
  github_pull_request: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubPullRequestTable).values({
        connectionId: rows.connection,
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
  },
  github_pull_review_submission: {
    ownedBy: 'workspace',
    seed: (executor, rows) =>
      executor.insert(githubPullReviewSubmissionTable).values({
        workspaceId: rows.workspace,
        userId: rows.bench,
        connectionId: rows.connection,
        idempotencyKey: rows.connection,
        pullRequestNodeId: 'PR_1',
        connectionKind: 'guest',
        repository: 'acme/app',
        number: 1,
        event: 'COMMENT',
        commitId: 'abc',
        postedAs: 'ada',
      }),
  },
  github_release: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubReleaseTable).values({
        connectionId: rows.connection,
        nodeId: 'RE_1',
        repositoryNodeId: 'R_1',
        tagName: 'v1',
        url,
        prerelease: false,
        publishedAt: at,
        syncedAt: at,
      }),
  },
  github_repo: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubRepoTable).values({
        connectionId: rows.connection,
        nodeId: 'R_1',
        fullName: 'acme/app',
        url,
        archived: false,
        syncedAt: at,
      }),
  },
  github_review_bot_review: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubReviewBotReviewTable).values({
        connectionId: rows.connection,
        pullRequestNodeId: 'PR_1',
        reviewerLogin: 'bot',
        headSha: 'abc',
        state: 'approved',
        submittedAt: at,
        syncedAt: at,
      }),
  },
  github_review_request: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubReviewRequestTable).values({
        connectionId: rows.connection,
        pullRequestNodeId: 'PR_1',
        reviewerKind: 'user',
        reviewer: 'ada',
        syncedAt: at,
      }),
  },
  github_sync: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor
        .insert(githubSyncTable)
        .values({ connectionId: rows.connection, lastAttemptedAt: at }),
  },
  github_sync_request: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor
        .insert(githubSyncRequestTable)
        .values({ connectionId: rows.connection, requestedAt: at }),
  },
  github_workflow_run: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(githubWorkflowRunTable).values({
        connectionId: rows.connection,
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
  },
  major_break_decision: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(majorBreakDecisionTable).values({
        userId: rows.bench,
        connectionId: rows.connection,
        repository: 'acme/app',
        workflow: 'ci',
        branch: 'main',
        runNumber: 1,
        runUrl: url,
        outcome: 'not_raised',
        reason: 'no_rule',
      }),
  },
  ticket_link_rule: {
    ownedBy: 'connection',
    seed: (executor, rows) =>
      executor.insert(ticketLinkRuleTable).values({
        connectionId: rows.connection,
        prefix: 'ABC',
        urlTemplate: 'https://tickets.example.com/{number}',
      }),
  },
} satisfies Record<string, RequestScopedFixture>;
