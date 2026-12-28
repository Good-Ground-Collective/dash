import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import type { ArtifactWidth } from '#src/artifacts/contracts/artifact-records.ts';
import { artifactRenderStatuses } from '#src/artifacts/definitions/artifact-render-statuses/artifact-render-statuses.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';

/**
 * Each rendering of one variant of a version at one width, queued so a renderer can check how it lays out and make its thumbnail. It is deleted with its version.
 *
 * A render is `pending` when queued, and `claimed_at` records when a renderer took it so another leaves it alone until the claim goes stale, and `claim_id` names that one claim, so a report from a claim since replaced can be told from the current one. `attempts` counts the claims made, so a render that keeps failing or going stale is given up on. It ends once, as `ok` with the `overflow_px` it measured and a `thumbnail_sha256`, or `failed` with the `failure`; neither changes again.
 */
export const artifactRenderTable = pgTable(
  'artifact_render',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    versionId: uuid('version_id')
      .notNull()
      .references(() => artifactVersionTable.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull(),
    width: text('width').$type<ArtifactWidth>().notNull(),
    status: text('status', { enum: artifactRenderStatuses })
      .notNull()
      .default('pending'),
    overflowPx: integer('overflow_px'),
    failure: text('failure'),
    thumbnailSha256: text('thumbnail_sha256'),
    attempts: integer('attempts').notNull().default(0),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    claimId: uuid('claim_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('artifact_render_version_variant_width_unique').on(
      table.versionId,
      table.variantKey,
      table.width,
    ),
    check(
      'artifact_render_width_check',
      sql`${table.width} in ('compact', 'wide')`,
    ),
    check(
      'artifact_render_status_check',
      sql`${table.status} in ('pending', 'ok', 'failed')`,
    ),
    RowPolicies.nestedRowPolicy('artifact_render_workspace', {
      through: table.versionId,
      parent: artifactVersionTable,
      parentKey: artifactVersionTable.id,
    }),
  ],
).enableRLS();
