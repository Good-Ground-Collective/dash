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
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  pullReviewEvents,
  pullReviewSubmissionStatuses,
} from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';

/**
 * Every review Dash posts to GitHub under a person's name, written before the call so a failure or a crash still leaves a record. It is deleted with the person; a connection that goes away leaves its rows with no connection.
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
    idempotencyKey: uuid('idempotency_key').notNull(),
    pullRequestNodeId: text('pull_request_node_id').notNull(),
    connectionId: uuid('connection_id').references(() => connectionTable.id, {
      onDelete: 'set null',
    }),
    connectionKind: text('connection_kind', {
      enum: ['owned', 'guest'],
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
  ],
);
