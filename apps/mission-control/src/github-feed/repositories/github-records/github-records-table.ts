import {
  boolean,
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
import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';

/** How the latest reads of a GitHub connection went, and whose work they read. */
export const githubSyncTable = pgTable(
  'github_sync',
  {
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
  },
  (table) => [
    ConnectionRowPolicies.connectionRowPolicy(
      'github_sync_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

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
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'github_repo_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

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
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'github_pull_request_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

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
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'github_release_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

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
    ConnectionRowPolicies.connectionRowPolicy(
      'github_review_request_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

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
    ConnectionRowPolicies.connectionRowPolicy(
      'github_review_bot_review_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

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
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'github_issue_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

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
    ConnectionRowPolicies.connectionRowPolicy(
      'github_assignment_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
