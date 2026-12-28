import {
  bigint,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { ConnectionRowPolicies } from '#src/connections/repositories/connections/connection-row-policies.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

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
    ConnectionRowPolicies.connectionRowPolicy(
      'github_check_rollup_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

/**
 * One check of a head commit, by name: every check on a repository's default branch head,
 * and the failing ones on the head of a pull request of the viewer's. `failing_since`
 * is when the check started failing, and survives reads that find it still failing.
 * `job_id` and `workflow_run_id` name the Actions job and run behind a check run, and are null for
 * anything else.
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
    ConnectionRowPolicies.connectionRowPolicy(
      'github_check_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();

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
  (table) => [
    primaryKey({ columns: [table.connectionId, table.nodeId] }),
    ConnectionRowPolicies.connectionRowPolicy(
      'github_workflow_run_workspace',
      table.connectionId,
    ),
  ],
).enableRLS();
