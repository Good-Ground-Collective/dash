import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  activityMergeStates,
  type ActivityIssueReference,
} from '@dash/integrations-core';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

/** How the latest reads of a GitHub connection went, and whose work they read. */
export const githubSyncTable = pgTable('github_sync', {
  connectionId: uuid('connection_id')
    .primaryKey()
    .references(() => connectionTable.id, { onDelete: 'cascade' }),
  viewerLogin: text('viewer_login'),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastAttemptedAt: timestamp('last_attempted_at', {
    withTimezone: true,
  }).notNull(),
  lastError: text('last_error'),
  truncated: boolean('truncated'),
  defaultBranchNotice: text('default_branch_notice'),
  rateLimitedUntil: timestamp('rate_limited_until', { withTimezone: true }),
});

export const githubRepoTable = pgTable(
  'github_repo',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    fullName: text('full_name').notNull(),
    url: text('url').notNull(),
    defaultBranch: text('default_branch'),
    defaultBranchHeadSha: text('default_branch_head_sha'),
    defaultBranchState: text('default_branch_state', {
      enum: ['pending', 'success', 'failure'],
    }),
    defaultBranchChecksTruncated: boolean('default_branch_checks_truncated')
      .notNull()
      .default(false),
    defaultBranchUnreadableReason: text('default_branch_unreadable_reason'),
    archived: boolean('archived').notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.connectionId, table.nodeId] })],
);

export const githubPullRequestTable = pgTable(
  'github_pull_request',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    repositoryNodeId: text('repository_node_id').notNull(),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    state: text('state', { enum: ['open', 'closed', 'merged'] }).notNull(),
    draft: boolean('draft').notNull(),
    mergeable: text('mergeable', {
      enum: ['mergeable', 'conflicting', 'unknown'],
    }).notNull(),
    mergeState: text('merge_state_status', {
      enum: activityMergeStates,
    }),
    reviewDecision: text('review_decision', {
      enum: ['approved', 'changes_requested', 'review_required'],
    }),
    author: text('author'),
    authorAvatarUrl: text('author_avatar_url'),
    authorIsBot: boolean('author_is_bot').notNull().default(false),
    headRef: text('head_ref').notNull(),
    headSha: text('head_sha').notNull(),
    checksUnreadable: boolean('checks_unreadable').notNull().default(false),
    additions: integer('additions'),
    deletions: integer('deletions'),
    changedFiles: integer('changed_files'),
    closingIssues: jsonb('closing_issues')
      .$type<ActivityIssueReference[]>()
      .notNull()
      .default([]),
    mergedAt: timestamp('merged_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.connectionId, table.nodeId] })],
);

export const githubReleaseTable = pgTable(
  'github_release',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    repositoryNodeId: text('repository_node_id').notNull(),
    tagName: text('tag_name').notNull(),
    name: text('name'),
    url: text('url').notNull(),
    author: text('author'),
    authorAvatarUrl: text('author_avatar_url'),
    prerelease: boolean('prerelease').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.connectionId, table.nodeId] })],
);

export const githubReviewRequestTable = pgTable(
  'github_review_request',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    reviewerKind: text('reviewer_kind', { enum: ['user', 'team'] }).notNull(),
    reviewer: text('reviewer').notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      name: 'github_review_request_pk',
      columns: [
        table.connectionId,
        table.pullRequestNodeId,
        table.reviewerKind,
        table.reviewer,
      ],
    }),
  ],
);

/** The checks and statuses on a pull request's head commit. */
export const githubCheckRollupTable = pgTable(
  'github_check_rollup',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    headSha: text('head_sha').notNull(),
    state: text('state', { enum: ['pending', 'success', 'failure'] }).notNull(),
    successCount: integer('success_count').notNull(),
    failureCount: integer('failure_count').notNull(),
    pendingCount: integer('pending_count').notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.pullRequestNodeId] }),
  ],
);

/** The latest review of a pull request by each Bot account that reviewed it, with the commit it was left on. A connection's list of review bots picks which of them count. The feed shows one as current only while that commit is the head. */
export const githubReviewBotReviewTable = pgTable(
  'github_review_bot_review',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    reviewerLogin: text('reviewer_login').notNull(),
    headSha: text('head_sha').notNull(),
    state: text('state', {
      enum: ['approved', 'changes_requested', 'commented'],
    }).notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.connectionId,
        table.pullRequestNodeId,
        table.reviewerLogin,
      ],
    }),
  ],
);

/**
 * One check of a head commit, by name: every check on a repository's default branch head,
 * and the failing ones on the head of a pull request of the viewer's. `failing_since`
 * is when the check started failing, and survives reads that find it still failing.
 * `job_id` and `workflow_run_id` name the Actions job and run behind a check run, and are null for anything else.
 */
export const githubCheckTable = pgTable(
  'github_check',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    subjectNodeId: text('subject_node_id').notNull(),
    subjectKind: text('subject_kind', {
      enum: ['default_branch', 'pull_request'],
    }).notNull(),
    name: text('name').notNull(),
    headSha: text('head_sha').notNull(),
    kind: text('kind', { enum: ['check_run', 'status'] }).notNull(),
    app: text('app'),
    state: text('state', {
      enum: ['success', 'failure', 'pending', 'neutral', 'skipped'],
    }).notNull(),
    url: text('url'),
    workflowRunId: bigint('workflow_run_id', { mode: 'number' }),
    jobId: bigint('job_id', { mode: 'number' }),
    description: text('description'),
    failingSince: timestamp('failing_since', { withTimezone: true }),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.connectionId, table.subjectNodeId, table.name],
    }),
    index('github_check_job_id_idx').on(table.jobId),
  ],
);

export const githubWorkflowRunTable = pgTable(
  'github_workflow_run',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    repositoryNodeId: text('repository_node_id').notNull(),
    pullRequestNodeId: text('pull_request_node_id'),
    workflowName: text('workflow_name').notNull(),
    runNumber: integer('run_number').notNull(),
    branch: text('branch').notNull(),
    headSha: text('head_sha').notNull(),
    event: text('event').notNull(),
    conclusion: text('conclusion', {
      enum: ['failure', 'timed_out', 'startup_failure'],
    }).notNull(),
    url: text('url').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.connectionId, table.nodeId] })],
);

export const githubIssueTable = pgTable(
  'github_issue',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    nodeId: text('node_id').notNull(),
    repositoryNodeId: text('repository_node_id').notNull(),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    author: text('author'),
    authorAvatarUrl: text('author_avatar_url'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.connectionId, table.nodeId] })],
);

/** Who a pull request or issue is waiting on. The feed finds a person's review requests and assigned issues here. */
export const githubAssignmentTable = pgTable(
  'github_assignment',
  {
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => connectionTable.id, { onDelete: 'cascade' }),
    subjectNodeId: text('subject_node_id').notNull(),
    subjectKind: text('subject_kind', {
      enum: ['pull_request', 'issue'],
    }).notNull(),
    login: text('login').notNull(),
    role: text('role', { enum: ['review_requested', 'assignee'] }).notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.connectionId,
        table.subjectNodeId,
        table.login,
        table.role,
      ],
    }),
  ],
);
