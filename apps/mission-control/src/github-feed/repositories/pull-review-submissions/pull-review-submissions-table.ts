import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  foreignKey,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  connectionKindSchema,
  type ConnectionKind,
} from '#src/github-feed/contracts/github-records.ts';
import {
  pullReviewEvents,
  pullReviewSubmissionStatuses,
} from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * Every review Dash posts to GitHub under a person's name, written before the call so a failure or a crash still leaves a record. It belongs to the workspace of the connection it was posted through. It is deleted with the person or that workspace; a connection that goes away leaves its rows with no connection.
 *
 * A review is `pending` from just before the GitHub call until the answer arrives, then `submitted` with GitHub's review id and URL, or `failed` with an error code. A crash between the call and the answer leaves it `pending`, and nothing sweeps it. `idempotency_key` is the person's key for one opening of the review dialog, so a retried request finds this row instead of posting again. `body` is untrusted text the person typed.
 */
export const githubPullReviewSubmissionTable = pgTable(
  'github_pull_review_submission',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    idempotencyKey: uuid('idempotency_key').notNull(),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    connectionId: uuid('connection_id'),
    connectionKind: text('connection_kind', {
      // SAFETY: The Zod enum is declared with a nonempty literal list.
      enum: connectionKindSchema.options as [
        ConnectionKind,
        ...ConnectionKind[],
      ],
    }).notNull(),
    repository: text('repository').notNull(),
    number: integer('number').notNull(),
    event: text('event', { enum: pullReviewEvents }).notNull(),
    body: text('body'),
    commitId: text('commit_id').notNull(),
    postedAs: text('posted_as').notNull(),
    status: text('status', { enum: pullReviewSubmissionStatuses })
      .notNull()
      .default('pending'),
    githubReviewId: text('github_review_id'),
    githubReviewUrl: text('github_review_url'),
    errorCode: text('error_code'),
    requestedAt: timestamp('requested_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'github_pull_review_submission_connection_id_workspace_fk',
      columns: [table.connectionId, table.workspaceId],
      foreignColumns: [connectionTable.id, connectionTable.workspaceId],
    }).onDelete('set null'),
    index('github_pull_review_submission_workspace_id_idx').on(
      table.workspaceId,
    ),
    uniqueIndex('github_pull_review_submission_key_idx').on(
      table.userId,
      table.idempotencyKey,
    ),
    index('github_pull_review_submission_requested_idx').on(
      table.userId,
      table.requestedAt,
    ),
    check(
      'github_pull_review_submission_status_check',
      sql`${table.status} in ('pending', 'submitted', 'failed')`,
    ),
    check(
      'github_pull_review_submission_event_check',
      sql`${table.event} in ('APPROVE', 'REQUEST_CHANGES', 'COMMENT')`,
    ),
    check(
      'github_pull_review_submission_connection_kind_check',
      sql`${table.connectionKind} in ('owned', 'guest')`,
    ),
    check(
      'github_pull_review_submission_outcome_check',
      sql`(${table.status} = 'pending' and ${table.finishedAt} is null and ${table.githubReviewId} is null and ${table.githubReviewUrl} is null and ${table.errorCode} is null) or (${table.status} = 'submitted' and ${table.finishedAt} is not null and ${table.githubReviewId} is not null and ${table.githubReviewUrl} is not null and ${table.errorCode} is null) or (${table.status} = 'failed' and ${table.finishedAt} is not null and ${table.errorCode} is not null and ${table.githubReviewId} is null and ${table.githubReviewUrl} is null)`,
    ),
    RowPolicies.workspaceRowPolicy('github_pull_review_submission_workspace'),
  ],
).enableRLS();
