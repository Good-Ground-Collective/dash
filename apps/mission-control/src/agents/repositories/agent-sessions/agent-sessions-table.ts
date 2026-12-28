import { agentHeartbeatStatuses } from '@good-ground-collective/agentic-communication-standards';
import {
  bigint,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import type {
  AgentHeartbeatAgent,
  AgentHeartbeatError,
  AgentHeartbeatPlugin,
  AgentHeartbeatQuestion,
  AgentHeartbeatWorkspace,
} from '#src/agents/contracts/agent-heartbeat.ts';
import { agentLivenesses } from '#src/agents/definitions/agent-liveness/agent-liveness.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** The `agent_id` of a session's own row. Subagents carry their own id; an empty string keeps the parent inside the primary key, where `null` could not be. */
export const parentAgentId = '';

/** The current state of each session and each subagent under it, as of the highest `seq` it has reported. Keyed by the principal that reported it, so another key sending the same `sessionId` gets a row of its own. `workspace_id` is the reporting principal's workspace, copied when the row is written, since `reported_by` cannot be relied on to recover it. `reported_by` has no foreign key: like `agent_heartbeat`, state stays when the account is revoked. `short_summary` is the one-line summary written for the exact text kept in `short_summary_source`, and only counts while `summary` still equals that text. `plugin` is the plugin version the session's hooks last reported running, kept when a later heartbeat leaves it out. */
export const agentSessionTable = pgTable(
  'agent_session',
  {
    reportedBy: uuid('reported_by').notNull(),
    sessionId: text('session_id').notNull(),
    agentId: text('agent_id').notNull().default(parentAgentId),
    reporterName: text('reporter_name').notNull(),
    benchId: text('bench_id'),
    harness: text('harness').notNull(),
    hue: text('hue').notNull().default('neutral'),
    status: text('status', { enum: agentHeartbeatStatuses }).notNull(),
    liveness: text('liveness', { enum: agentLivenesses })
      .notNull()
      .default('live'),
    livenessChangedAt: timestamp('liveness_changed_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    summary: text('summary'),
    shortSummary: text('short_summary'),
    shortSummarySource: text('short_summary_source'),
    question: jsonb('question').$type<AgentHeartbeatQuestion>(),
    error: jsonb('error').$type<AgentHeartbeatError>(),
    taskId: text('task_id'),
    workspace: jsonb('workspace').$type<AgentHeartbeatWorkspace>(),
    machine: text('machine'),
    agent: jsonb('agent').$type<AgentHeartbeatAgent>(),
    plugin: jsonb('plugin').$type<AgentHeartbeatPlugin>(),
    highestSeq: bigint('highest_seq', { mode: 'number' }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    reportedAt: timestamp('reported_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({
      columns: [table.reportedBy, table.sessionId, table.agentId],
    }),
    index('agent_session_updated_at_idx').on(table.updatedAt),
    index('agent_session_workspace_id_updated_at_idx').on(
      table.workspaceId,
      table.updatedAt,
    ),
    RowPolicies.workspaceRowPolicy('agent_session_workspace'),
  ],
).enableRLS();
