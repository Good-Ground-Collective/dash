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
  foreignKey,
} from 'drizzle-orm/pg-core';

import type {
  ArtifactKind,
  ArtifactLinks,
} from '#src/artifacts/contracts/artifact-records.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * Each artifact an agent handed Dash, kept across its revisions so one card shows the newest. It belongs to the workspace its publisher was in when it was first recorded, every member of which may read it and comment on it, and is deleted with that workspace or with the reporting agent's or bench's account.
 *
 * `id` is the `artifactId` the agent chose and is stable across versions. A row is created by the first version recorded, and `latest_version`, `title`, `kind` and `links` follow the highest version since; `updated_at` moves with them. The questions it is attached to are in `artifact_question`.
 */
export const artifactTable = pgTable(
  'artifact',
  {
    id: uuid('id').primaryKey(),
    serviceProfileId: uuid('service_profile_id').notNull(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    agentId: text('agent_id'),
    title: text('title').notNull(),
    kind: text('kind').$type<ArtifactKind>().notNull(),
    links: jsonb('links').$type<ArtifactLinks>(),
    latestVersion: integer('latest_version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'artifact_service_profile_id_workspace_fk',
      columns: [table.serviceProfileId, table.workspaceId],
      foreignColumns: [
        serviceProfileTable.principalId,
        serviceProfileTable.workspaceId,
      ],
    }).onDelete('cascade'),
    index('artifact_service_profile_idx').on(
      table.serviceProfileId,
      table.updatedAt,
    ),
    index('artifact_workspace_idx').on(table.workspaceId),
    unique('artifact_id_workspace_id_unique').on(table.id, table.workspaceId),
    check(
      'artifact_kind_check',
      sql`${table.kind} in ('html', 'image', 'markdown', 'document', 'mermaid')`,
    ),
    RowPolicies.workspaceRowPolicy('artifact_workspace'),
  ],
).enableRLS();
