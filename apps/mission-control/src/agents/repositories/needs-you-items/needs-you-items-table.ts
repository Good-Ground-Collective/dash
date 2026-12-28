import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import { needsYouKinds } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { needsYouResolvedReasons } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';
import { parentAgentId } from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** One row per thing waiting on a person: a question an agent raised, a session that stopped responding, an objective setting that lost its node, a Jira issue due this week, a watched workflow failing on its default branch, a mention the classifier judged to need them, or an artifact an agent made for them without a question. A session or subagent has at most one open row, and so does an objective of a person, an issue of a connection, a workflow of a repository and a mention of a person; resolved rows stay. An artifact has one `artifact_to_look_at` row for good, open or resolved, so closing it or a new version of the artifact never brings it back. An agent row says in `resolved_reason` why it closed, and has none when it closed before that was recorded. `orphaned_objective` and `jira_due_issue` rows are no longer opened and every open one is closed; they remain only as history. `reported_by` has no foreign key, like `agent_session`. Agent rows carry `reported_by` and `session_id`; `orphaned_objective` rows carry `owner_user_id` and `node_id` instead; `jira_due_issue` rows carry `owner_user_id`, the `connection_id` it was read through, and the issue's key, summary, link and due date; `major_break` rows carry `owner_user_id`, the `connection_id` the repository was read through, and the repository, workflow, branch and failing run; `mention` rows carry `owner_user_id`, the provider and id of the mention, its author, excerpt, link, subject and urgency, and no connection, so closing them follows the mention and not a connection read; `artifact_to_look_at` rows carry `owner_user_id` and `artifact_id`, and are deleted with the artifact.
 *
 * `workspace_id` is the workspace the item belongs to, and it is deleted with it: an agent item's is its reporting account's, a `major_break` or `jira_due_issue` row's its connection's, an `artifact_to_look_at` row's its artifact's, and a `mention` row's the workspace the mention was read in. The database refuses a row whose workspace differs from its connection's or its artifact's. A mention item has no foreign key to `mention`, because items outlive their mention: retention and forgetting delete the mention first and close the item afterwards. An agent row's workspace is not checked against its account, because `reported_by` has none. A person's own items stay when they leave the workspace, unseen while they are out. */
export const needsYouItemTable = pgTable(
  'needs_you_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    reportedBy: uuid('reported_by'),
    sessionId: text('session_id'),
    agentId: text('agent_id').notNull().default(parentAgentId),
    kind: text('kind', { enum: needsYouKinds })
      .notNull()
      .default('needs_input'),
    question: jsonb('question').$type<AgentHeartbeatQuestion>(),
    ownerUserId: uuid('owner_user_id').references(() => userTable.id, {
      onDelete: 'cascade',
    }),
    nodeId: text('node_id'),
    objectiveTitle: text('objective_title'),
    connectionId: uuid('connection_id'),
    issueKey: text('issue_key'),
    issueSummary: text('issue_summary'),
    issueUrl: text('issue_url'),
    issueDueDate: date('issue_due_date', { mode: 'string' }),
    breakRepository: text('break_repository'),
    breakWorkflow: text('break_workflow'),
    breakBranch: text('break_branch'),
    breakRunNumber: integer('break_run_number'),
    breakRunUrl: text('break_run_url'),
    breakLastRunAt: timestamp('break_last_run_at', { withTimezone: true }),
    mentionProvider: text('mention_provider'),
    mentionExternalId: text('mention_external_id'),
    mentionAuthor: text('mention_author'),
    mentionExcerpt: text('mention_excerpt'),
    mentionUrl: text('mention_url'),
    mentionSubject: text('mention_subject'),
    mentionUrgency: integer('mention_urgency'),
    artifactId: uuid('artifact_id'),
    openedAt: timestamp('opened_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedReason: text('resolved_reason', { enum: needsYouResolvedReasons }),
  },
  (table) => [
    foreignKey({
      name: 'needs_you_item_connection_workspace_fk',
      columns: [table.connectionId, table.workspaceId],
      foreignColumns: [connectionTable.id, connectionTable.workspaceId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'needs_you_item_artifact_workspace_fk',
      columns: [table.artifactId, table.workspaceId],
      foreignColumns: [artifactTable.id, artifactTable.workspaceId],
    }).onDelete('cascade'),
    index('needs_you_item_workspace_kind_resolved_idx').on(
      table.workspaceId,
      table.kind,
      table.resolvedAt,
    ),
    uniqueIndex('needs_you_item_open_idx')
      .on(table.reportedBy, table.sessionId, table.agentId)
      .where(
        sql`${table.resolvedAt} is null and ${table.kind} in ('needs_input', 'stopped_responding')`,
      ),
    uniqueIndex('needs_you_item_open_objective_idx')
      .on(table.ownerUserId, table.nodeId)
      .where(
        sql`${table.resolvedAt} is null and ${table.kind} = 'orphaned_objective'`,
      ),
    uniqueIndex('needs_you_item_open_jira_idx')
      .on(table.connectionId, table.issueKey)
      .where(
        sql`${table.resolvedAt} is null and ${table.kind} = 'jira_due_issue'`,
      ),
    uniqueIndex('needs_you_item_open_break_idx')
      .on(table.connectionId, table.breakRepository, table.breakWorkflow)
      .where(
        sql`${table.resolvedAt} is null and ${table.kind} = 'major_break'`,
      ),
    uniqueIndex('needs_you_item_open_mention_idx')
      .on(
        table.workspaceId,
        table.ownerUserId,
        table.mentionProvider,
        table.mentionExternalId,
      )
      .where(sql`${table.resolvedAt} is null and ${table.kind} = 'mention'`),
    uniqueIndex('needs_you_item_artifact_idx').on(table.artifactId),
    check(
      'needs_you_item_mention_urgency_check',
      sql`${table.mentionUrgency} is null or ${table.mentionUrgency} between 1 and 5`,
    ),
    check(
      'needs_you_item_subject_check',
      sql`(${table.kind} = 'orphaned_objective' and ${table.ownerUserId} is not null and ${table.nodeId} is not null and ${table.reportedBy} is null and ${table.sessionId} is null and ${table.connectionId} is null and ${table.issueKey} is null and ${table.breakRepository} is null and ${table.breakWorkflow} is null and ${table.breakBranch} is null and ${table.breakRunNumber} is null and ${table.breakRunUrl} is null and ${table.mentionProvider} is null and ${table.mentionExternalId} is null and ${table.mentionAuthor} is null and ${table.mentionExcerpt} is null and ${table.mentionUrl} is null and ${table.mentionSubject} is null and ${table.mentionUrgency} is null and ${table.artifactId} is null) or (${table.kind} = 'jira_due_issue' and ${table.ownerUserId} is not null and ${table.connectionId} is not null and ${table.issueKey} is not null and ${table.issueSummary} is not null and ${table.issueUrl} is not null and ${table.issueDueDate} is not null and ${table.reportedBy} is null and ${table.sessionId} is null and ${table.nodeId} is null and ${table.objectiveTitle} is null and ${table.breakRepository} is null and ${table.breakWorkflow} is null and ${table.breakBranch} is null and ${table.breakRunNumber} is null and ${table.breakRunUrl} is null and ${table.mentionProvider} is null and ${table.mentionExternalId} is null and ${table.mentionAuthor} is null and ${table.mentionExcerpt} is null and ${table.mentionUrl} is null and ${table.mentionSubject} is null and ${table.mentionUrgency} is null and ${table.artifactId} is null) or (${table.kind} = 'major_break' and ${table.ownerUserId} is not null and ${table.connectionId} is not null and ${table.breakRepository} is not null and ${table.breakWorkflow} is not null and ${table.breakBranch} is not null and ${table.breakRunNumber} is not null and ${table.breakRunUrl} is not null and ${table.reportedBy} is null and ${table.sessionId} is null and ${table.nodeId} is null and ${table.objectiveTitle} is null and ${table.issueKey} is null and ${table.mentionProvider} is null and ${table.mentionExternalId} is null and ${table.mentionAuthor} is null and ${table.mentionExcerpt} is null and ${table.mentionUrl} is null and ${table.mentionSubject} is null and ${table.mentionUrgency} is null and ${table.artifactId} is null) or (${table.kind} in ('needs_input', 'stopped_responding') and ${table.reportedBy} is not null and ${table.sessionId} is not null and ${table.ownerUserId} is null and ${table.nodeId} is null and ${table.objectiveTitle} is null and ${table.connectionId} is null and ${table.issueKey} is null and ${table.breakRepository} is null and ${table.breakWorkflow} is null and ${table.breakBranch} is null and ${table.breakRunNumber} is null and ${table.breakRunUrl} is null and ${table.mentionProvider} is null and ${table.mentionExternalId} is null and ${table.mentionAuthor} is null and ${table.mentionExcerpt} is null and ${table.mentionUrl} is null and ${table.mentionSubject} is null and ${table.mentionUrgency} is null and ${table.artifactId} is null) or (${table.kind} = 'mention' and ${table.ownerUserId} is not null and ${table.mentionProvider} is not null and ${table.mentionExternalId} is not null and ${table.mentionAuthor} is not null and ${table.mentionExcerpt} is not null and ${table.mentionUrl} is not null and ${table.mentionSubject} is not null and ${table.mentionUrgency} is not null and ${table.reportedBy} is null and ${table.sessionId} is null and ${table.nodeId} is null and ${table.objectiveTitle} is null and ${table.connectionId} is null and ${table.issueKey} is null and ${table.breakRepository} is null and ${table.breakWorkflow} is null and ${table.breakBranch} is null and ${table.breakRunNumber} is null and ${table.breakRunUrl} is null and ${table.artifactId} is null) or (${table.kind} = 'artifact_to_look_at' and ${table.ownerUserId} is not null and ${table.artifactId} is not null and ${table.reportedBy} is null and ${table.sessionId} is null and ${table.nodeId} is null and ${table.objectiveTitle} is null and ${table.connectionId} is null and ${table.issueKey} is null and ${table.breakRepository} is null and ${table.breakWorkflow} is null and ${table.breakBranch} is null and ${table.breakRunNumber} is null and ${table.breakRunUrl} is null and ${table.mentionProvider} is null and ${table.mentionExternalId} is null and ${table.mentionAuthor} is null and ${table.mentionExcerpt} is null and ${table.mentionUrl} is null and ${table.mentionSubject} is null and ${table.mentionUrgency} is null)`,
    ),
    RowPolicies.workspaceRowPolicy('needs_you_item_workspace'),
  ],
).enableRLS();

/** Matches the agent rows that hold an open slot, as `needs_you_item_open_idx` does. */
export const openAgentItem = sql`${needsYouItemTable.resolvedAt} is null and ${needsYouItemTable.kind} in ('needs_input', 'stopped_responding')`;

/** Matches the major break rows that hold an open slot, as `needs_you_item_open_break_idx` does. */
export const openMajorBreakItem = sql`${needsYouItemTable.resolvedAt} is null and ${needsYouItemTable.kind} = 'major_break'`;

/** Matches the mention rows that hold an open slot, as `needs_you_item_open_mention_idx` does. */
export const openMentionItem = sql`${needsYouItemTable.resolvedAt} is null and ${needsYouItemTable.kind} = 'mention'`;
