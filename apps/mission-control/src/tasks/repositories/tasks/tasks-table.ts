import { knownTaskNetworkModes } from '@good-ground-collective/agentic-communication-standards';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { TaskWorkspaceKeys } from '#src/tasks/repositories/task-workspace-keys/task-workspace-keys.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import {
  type TaskLinks,
  taskSlotWeightRange,
} from '#src/tasks/contracts/task.ts';
import type { RunJiraAccess } from '#src/tasks/contracts/jira-run-credentials/run-jira-access.ts';
import type { MissionSettings } from '#src/tasks/contracts/task-mission.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import {
  taskOrigins,
  taskStates,
  threadScopeKinds,
} from '#src/tasks/definitions/task-states/task-states.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * One row per run of a question on a bench. A bench claims a `queued` task under a claim id and
 * holds it with a lease it must keep renewing; the claim id fences every later call. The row
 * outlives its bench: removing the bench's service account nulls `service_profile_id` and
 * `bench_name` keeps the name. It belongs to `workspace_id`, the same workspace as its thread, and
 * runs only on a bench of that workspace; `owner_user_id` is who started the work, whose Claude token
 * its run draws on, and `author_user_id` is who asked for this task of it, which any member of the
 * workspace may do in a follow-up or a retry, or null once their account is deleted. It is deleted
 * with its thread or its workspace. Colleagues write on it too, so deleting a person who started
 * work there is refused.
 *
 * A `chat` task is held only while its runner is alive. When the runner exits it becomes
 * `resumable` with `resumable_at` set and the claim stays as it was, so it counts against no slot.
 * The next message queues it again, and a chat resumable for seven days closes as done.
 * `interrupt_requested_at` is a member's request to stop the current turn, taken once by the
 * bench.
 *
 * A member of the mission's workspace may pause, resume and stop it. `pause_requested_at` and `resume_requested_at`
 * wait for the bench, which hears each once; `paused_at` is set while the mission is paused.
 * `stop_requested_at` stays once set, and `stop_served_at` is when the current claim heard of it.
 *
 * The bench, agent profile and parent task it names belong to its workspace too, and removing
 * one of them nulls only the column that names it.
 *
 * `agent_profile_id` is the agent the task runs as, and null when it runs as its owner.
 * `claude_token_id` is the Claude token the latest claim chose for the run, and null before a
 * claim or once that token is removed.
 *
 * A `chat` task with `mission_objective_id` set is a mission, whose scope and settings are set with
 * it, and each workspace has at most one unended mission per objective, whoever started it,
 * because a mission's status and handoff are kept per workspace and scope. The objective is named by its
 * tracker node id and is not a foreign key, because objective rows are replaced on every sync.
 * A `chat` task that is no mission may instead have `preparation_objective_id` set, naming in the
 * same way the objective whose planning it prepares, and each workspace has at most one unended
 * preparation chat per objective.
 * `claude_token_pin_id` is the Claude token the owner chose for the task.
 *
 * `network` is what the person who started the task let it reach, null meaning `internet`.
 *
 * `model` and `effort` are what a chat asks Claude Code for, each null while none is chosen, which
 * leaves Claude Code's default.
 *
 * `credentials_revoked_at` is set on a held task when a credential its run draws on is taken away.
 * Its lease is no longer extended, and the run ends as `RevokedRunEndings` says. It is cleared
 * when the task is queued or claimed again.
 *
 * `jira_access` is the Jira site and the kind of access, the app or a service account, of the
 * latest Jira login given to the run. It is written before the login is answered, cleared when the
 * task is queued or claimed again, and kept when it ends.
 *
 * `result_artifact_id` is not a foreign key because artifacts cascade by their own rules and a task
 * row must outlive them.
 */
export const taskTable = pgTable(
  'task',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    threadId: uuid('thread_id').notNull(),
    parentTaskId: uuid('parent_task_id'),
    origin: text('origin', { enum: taskOrigins }).notNull(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'restrict' }),
    serviceProfileId: uuid('service_profile_id'),
    benchName: text('bench_name').notNull(),
    authorUserId: uuid('author_user_id').references(() => userTable.id, {
      onDelete: 'set null',
    }),
    agentProfileId: uuid('agent_profile_id'),
    claudeTokenId: uuid('claude_token_id').references(
      () => claudeTokenTable.id,
      { onDelete: 'set null' },
    ),
    kind: text('kind').notNull(),
    question: text('question').notNull(),
    repository: text('repository'),
    links: jsonb('links').$type<TaskLinks>().notNull().default({}),
    state: text('state', { enum: taskStates }).notNull().default('queued'),
    failureReason: text('failure_reason'),
    failureMessage: text('failure_message'),
    claimId: uuid('claim_id'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    cancelRequestedAt: timestamp('cancel_requested_at', { withTimezone: true }),
    interruptRequestedAt: timestamp('interrupt_requested_at', {
      withTimezone: true,
    }),
    resumableAt: timestamp('resumable_at', { withTimezone: true }),
    pauseRequestedAt: timestamp('pause_requested_at', { withTimezone: true }),
    pausedAt: timestamp('paused_at', { withTimezone: true }),
    resumeRequestedAt: timestamp('resume_requested_at', { withTimezone: true }),
    stopRequestedAt: timestamp('stop_requested_at', { withTimezone: true }),
    stopServedAt: timestamp('stop_served_at', { withTimezone: true }),
    credentialsRevokedAt: timestamp('credentials_revoked_at', {
      withTimezone: true,
    }),
    jiraAccess: jsonb('jira_access').$type<RunJiraAccess>(),
    sessionId: text('session_id'),
    questionId: text('question_id'),
    resultArtifactId: text('result_artifact_id'),
    resultArtifactVersion: integer('result_artifact_version'),
    answer: text('answer'),
    costUsd: numeric('cost_usd', { mode: 'number' }),
    numTurns: integer('num_turns'),
    lastProgressAt: timestamp('last_progress_at', { withTimezone: true }),
    lastSeq: integer('last_seq'),
    queuedAt: timestamp('queued_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    slotWeight: integer('slot_weight').notNull().default(1),
    missionObjectiveId: text('mission_objective_id'),
    missionScopeKind: text('mission_scope_kind', { enum: threadScopeKinds }),
    missionScopeId: text('mission_scope_id'),
    claudeTokenPinId: uuid('claude_token_pin_id').references(
      () => claudeTokenTable.id,
      { onDelete: 'set null' },
    ),
    missionSettings: jsonb('mission_settings').$type<MissionSettings>(),
    network: text('network', { enum: knownTaskNetworkModes }),
    preparationObjectiveId: text('preparation_objective_id'),
    model: text('model'),
    effort: text('effort'),
  },
  (table) => [
    foreignKey({
      name: 'task_thread_workspace_fk',
      columns: [table.threadId, table.workspaceId],
      foreignColumns: [researchThreadTable.id, researchThreadTable.workspaceId],
    }).onDelete('cascade'),
    ...TaskWorkspaceKeys.of(table),
    unique('task_id_workspace_id_unique').on(table.id, table.workspaceId),
    index('task_workspace_queued_idx').on(table.workspaceId, table.queuedAt),
    index('task_claim_idx').on(
      table.serviceProfileId,
      table.state,
      table.queuedAt,
    ),
    index('task_sweep_idx').on(table.state, table.leaseExpiresAt),
    index('task_thread_idx').on(table.threadId),
    index('task_owner_idx').on(table.ownerUserId),
    index('task_parent_idx').on(table.parentTaskId),
    uniqueIndex('task_open_mission_idx')
      .on(table.workspaceId, table.missionObjectiveId)
      .where(
        sql`${table.missionObjectiveId} is not null and ${table.state} in ('queued', 'running', 'waiting_on_you', 'resumable')`,
      ),
    uniqueIndex('task_open_preparation_idx')
      .on(table.workspaceId, table.preparationObjectiveId)
      .where(
        sql`${table.preparationObjectiveId} is not null and ${table.state} in ('queued', 'running', 'waiting_on_you', 'resumable')`,
      ),
    check(
      'task_preparation_check',
      sql`${table.preparationObjectiveId} is null or (${table.kind} = 'chat' and ${table.missionObjectiveId} is null)`,
    ),
    check(
      'task_mission_columns_check',
      sql`num_nonnulls(${table.missionObjectiveId}, ${table.missionScopeKind}, ${table.missionScopeId}, ${table.missionSettings}) in (0, 4)`,
    ),
    check(
      'task_mission_scope_kind_check',
      sql`${table.missionScopeKind} is null or ${table.missionScopeKind} in ('epic', 'initiative')`,
    ),
    check(
      'task_state_check',
      sql`${table.state} in ('queued', 'running', 'waiting_on_you', 'resumable', 'done', 'failed', 'cancelled')`,
    ),
    check(
      'task_origin_check',
      sql`${table.origin} in ('new', 'follow_up', 'retry')`,
    ),
    check(
      'task_slot_weight_check',
      sql`${table.slotWeight} between ${sql.raw(String(taskSlotWeightRange.min))} and ${sql.raw(String(taskSlotWeightRange.max))}`,
    ),
    check(
      'task_network_check',
      sql`${table.network} is null or ${table.network} in ('internet', 'local')`,
    ),
    RowPolicies.workspaceRowPolicy('task_workspace'),
  ],
).enableRLS();
