import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import type {
  ArtifactCommentAnchor,
  ArtifactCommentTextAnchor,
} from '#src/artifacts/contracts/artifact-comment-records.ts';
import { artifactCommentStatuses } from '#src/artifacts/definitions/artifact-comment-statuses/artifact-comment-statuses.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { ArtifactRowPolicies } from '#src/artifacts/repositories/artifacts/artifact-row-policies.ts';

/**
 * Each comment a person made on an artifact, pinned to an element, to a passage of a document, or general. It is deleted with its artifact, and its author’s account can’t be deleted while it exists.
 *
 * `id` becomes the envelope id of the `artifact.comment` message that carries it to the agent. `version` is the version it was made on, and `anchor` or `text_anchor` holds what is needed to find the element or passage again on a newer one; a comment has at most one of them. `number` counts the artifact's comments from 1 and labels its pin. A comment is `open` until a version lists it in `addresses`, which makes it `addressed` in that version (`addressed_in_version`), or its author resolves it. `delivered_at` stays null until the comment has been written to the agent's inbox.
 */
export const artifactCommentTable = pgTable(
  'artifact_comment',
  {
    id: uuid('id').primaryKey(),
    artifactId: uuid('artifact_id')
      .notNull()
      .references(() => artifactTable.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    variantKey: text('variant_key'),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    body: text('body').notNull(),
    anchor: jsonb('anchor').$type<ArtifactCommentAnchor>(),
    textAnchor: jsonb('text_anchor').$type<ArtifactCommentTextAnchor>(),
    number: integer('number').notNull(),
    status: text('status', { enum: artifactCommentStatuses })
      .notNull()
      .default('open'),
    addressedInVersion: integer('addressed_in_version'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('artifact_comment_artifact_number_unique').on(
      table.artifactId,
      table.number,
    ),
    index('artifact_comment_author_idx').on(table.authorUserId),
    check(
      'artifact_comment_status_check',
      sql`${table.status} in ('open', 'addressed', 'resolved')`,
    ),
    check(
      'artifact_comment_one_anchor_check',
      sql`${table.anchor} is null or ${table.textAnchor} is null`,
    ),
    check(
      'artifact_comment_body_check',
      sql`char_length(${table.body}) between 1 and 4000`,
    ),
    ArtifactRowPolicies.artifactRowPolicy(
      'artifact_comment_workspace',
      table.artifactId,
    ),
  ],
).enableRLS();
