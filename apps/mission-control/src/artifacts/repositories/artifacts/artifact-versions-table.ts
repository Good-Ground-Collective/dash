import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import type {
  ArtifactKind,
  ArtifactLinks,
  ArtifactProblem,
  ArtifactVariant,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';
import { artifactAudiences } from '#src/artifacts/definitions/artifact-audiences/artifact-audiences.ts';
import { artifactVersionStatuses } from '#src/artifacts/definitions/artifact-version-statuses/artifact-version-statuses.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { ArtifactRowPolicies } from '#src/artifacts/repositories/artifacts/artifact-row-policies.ts';

/**
 * Each version of an artifact, as the `agent.artifact` message that reported it described it, including its `title`, `kind` and `links`, which are null when it named none, and its `audience`, which is `record` unless the message said `owner`. It is deleted with its artifact.
 *
 * `id` is that message's envelope id, so recording the same message again changes nothing. A version is `pending` until Dash has checked it; then it is `accepted` and may be shown, or `rejected` with the `problems` found, and it stays that way. `variants` name the content by hash, and the bytes live in `artifact_object`. `status_delivered_at` stays null until the verdict of a settled version has been written to the agent's inbox as an `artifact.status`. `verdict_delivered_at` stays null until the verdict has been told to whatever waits on the artifact, such as its question, so a verdict that failed to reach it is told again.
 */
export const artifactVersionTable = pgTable(
  'artifact_version',
  {
    id: uuid('id').primaryKey(),
    artifactId: uuid('artifact_id')
      .notNull()
      .references(() => artifactTable.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    kind: text('kind').$type<ArtifactKind>().notNull(),
    links: jsonb('links').$type<ArtifactLinks>(),
    audience: text('audience', { enum: artifactAudiences })
      .notNull()
      .default('record'),
    widths: text('widths').array().$type<ArtifactWidth[]>().notNull(),
    variants: jsonb('variants').$type<ArtifactVariant[]>().notNull(),
    addresses: uuid('addresses')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    status: text('status', { enum: artifactVersionStatuses })
      .notNull()
      .default('pending'),
    problems: jsonb('problems').$type<ArtifactProblem[]>(),
    statusDeliveredAt: timestamp('status_delivered_at', {
      withTimezone: true,
    }),
    verdictDeliveredAt: timestamp('verdict_delivered_at', {
      withTimezone: true,
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('artifact_version_artifact_version_unique').on(
      table.artifactId,
      table.version,
    ),
    check(
      'artifact_version_kind_check',
      sql`${table.kind} in ('html', 'image', 'markdown', 'document', 'mermaid')`,
    ),
    check(
      'artifact_version_audience_check',
      sql`${table.audience} in ('owner', 'record')`,
    ),
    check(
      'artifact_version_status_check',
      sql`${table.status} in ('pending', 'accepted', 'rejected')`,
    ),
    ArtifactRowPolicies.artifactRowPolicy(
      'artifact_version_workspace',
      table.artifactId,
    ),
  ],
).enableRLS();
