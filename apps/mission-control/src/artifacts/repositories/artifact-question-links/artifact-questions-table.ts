import {
  index,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { ArtifactRowPolicies } from '#src/artifacts/repositories/artifacts/artifact-row-policies.ts';

/**
 * The questions an artifact is attached to. An artifact may be attached to any number of the questions its agent asks in the session it was made in, and a question to any number of artifacts. A row is deleted with either its artifact or its question.
 */
export const artifactQuestionTable = pgTable(
  'artifact_question',
  {
    artifactId: uuid('artifact_id')
      .notNull()
      .references(() => artifactTable.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => agentQuestionTable.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.artifactId, table.questionId] }),
    index('artifact_question_question_idx').on(table.questionId),
    ArtifactRowPolicies.artifactRowPolicy(
      'artifact_question_workspace',
      table.artifactId,
      RowPolicies.visibleParent({
        through: table.questionId,
        parent: agentQuestionTable,
        parentKey: agentQuestionTable.id,
      }),
    ),
  ],
).enableRLS();
