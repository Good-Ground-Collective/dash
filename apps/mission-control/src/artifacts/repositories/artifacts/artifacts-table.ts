import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import type {
  ArtifactKind,
  ArtifactLinks,
} from '#src/artifacts/contracts/artifact-records.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/**
 * Each artifact an agent handed Dash, kept across its revisions so one card shows the newest. It is deleted with the reporting agent's or bench's account, and its owner (`service_profile.owner_user_id`) is who may see it.
 *
 * `id` is the `artifactId` the agent chose and is stable across versions. A row is created by the first version recorded, and `latest_version`, `title`, `kind` and `links` follow the highest version since; `updated_at` moves with them. `question_id` links the artifact to the question it was made for and is cleared if that question is deleted.
 */
export const artifactTable = pgTable(
  'artifact',
  {
    id: uuid('id').primaryKey(),
    serviceProfileId: uuid('service_profile_id')
      .notNull()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    sessionId: text('session_id').notNull(),
    agentId: text('agent_id'),
    questionId: uuid('question_id').references(() => agentQuestionTable.id, {
      onDelete: 'set null',
    }),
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
    index('artifact_service_profile_idx').on(
      table.serviceProfileId,
      table.updatedAt,
    ),
    index('artifact_question_idx').on(table.questionId),
    check(
      'artifact_kind_check',
      sql`${table.kind} in ('html', 'image', 'markdown', 'mermaid')`,
    ),
  ],
);
