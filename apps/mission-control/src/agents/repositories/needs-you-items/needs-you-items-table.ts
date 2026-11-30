import { sql } from 'drizzle-orm';
import {
  check,
  date,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import { needsYouKinds } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { parentAgentId } from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

/** One row per thing waiting on a person: a question an agent raised, a session that stopped responding, an objective setting that lost its node, or a Jira issue due this week. A session or subagent has at most one open row, and so does an objective of a person and an issue of a connection; resolved rows stay. `reported_by` has no foreign key, like `agent_session`. Agent rows carry `reported_by` and `session_id`; `orphaned_objective` rows carry `owner_user_id` and `node_id` instead; `jira_due_issue` rows carry `owner_user_id`, the `connection_id` it was read through, and the issue's key, summary, link and due date. */
export const needsYouItemTable = pgTable(
  'needs_you_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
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
    connectionId: uuid('connection_id').references(() => connectionTable.id, {
      onDelete: 'cascade',
    }),
    issueKey: text('issue_key'),
    issueSummary: text('issue_summary'),
    issueUrl: text('issue_url'),
    issueDueDate: date('issue_due_date', { mode: 'string' }),
    openedAt: timestamp('opened_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => [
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
    check(
      'needs_you_item_subject_check',
      sql`(${table.kind} = 'orphaned_objective' and ${table.ownerUserId} is not null and ${table.nodeId} is not null and ${table.reportedBy} is null and ${table.sessionId} is null and ${table.connectionId} is null and ${table.issueKey} is null) or (${table.kind} = 'jira_due_issue' and ${table.ownerUserId} is not null and ${table.connectionId} is not null and ${table.issueKey} is not null and ${table.issueSummary} is not null and ${table.issueUrl} is not null and ${table.issueDueDate} is not null and ${table.reportedBy} is null and ${table.sessionId} is null and ${table.nodeId} is null and ${table.objectiveTitle} is null) or (${table.kind} in ('needs_input', 'stopped_responding') and ${table.reportedBy} is not null and ${table.sessionId} is not null and ${table.ownerUserId} is null and ${table.nodeId} is null and ${table.objectiveTitle} is null and ${table.connectionId} is null and ${table.issueKey} is null)`,
    ),
  ],
);

/** Matches the agent rows that hold an open slot, as `needs_you_item_open_idx` does. */
export const openAgentItem = sql`${needsYouItemTable.resolvedAt} is null and ${needsYouItemTable.kind} in ('needs_input', 'stopped_responding')`;

/** Matches the objective rows that hold an open slot, as `needs_you_item_open_objective_idx` does. */
export const openObjectiveItem = sql`${needsYouItemTable.resolvedAt} is null and ${needsYouItemTable.kind} = 'orphaned_objective'`;

/** Matches the Jira issue rows that hold an open slot, as `needs_you_item_open_jira_idx` does. */
export const openJiraIssueItem = sql`${needsYouItemTable.resolvedAt} is null and ${needsYouItemTable.kind} = 'jira_due_issue'`;
