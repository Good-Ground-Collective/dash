import type {
  AgentAnswer,
  AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { agentQuestionAnsweredIns } from '#src/questions/definitions/agent-question-answered-in/agent-question-answered-in.ts';
import { agentQuestionStatuses } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';
import { ServiceProfileRowPolicies } from '#src/auth/repositories/service-principals/service-profile-row-policies.ts';

/**
 * Each question an agent asked a person, kept with its answer so Dash can show a card, accept an answer only for a question still open, and hand the answer back to the agent's forwarder once. It is deleted with the agent's account.
 *
 * A question is `open` until someone answers it. An answer given in Dash makes it `answered`, and it stays there until the forwarder that reports for the agent takes it and acknowledges, which makes it `delivered`; until then the forwarder gets it again. A question answered in the terminal is `answered` with `answered_in` `terminal` and is never delivered. The agent can take a question back (`withdrawn`), and Dash closes one when its session ends (`cancelled`). Only an open question changes by being answered or closed, so whoever gets there first decides how it ended. `closed_at` is set when the question reaches an end: delivered, answered in the terminal, withdrawn or cancelled.
 *
 * `id` is the id of the `agent.question` message, which is kept whole in `message`. `answer` is the `agent.answer` message: the one Dash made for an answer in Dash, or the agent's own when it withdrew or answered in the terminal, which is also where a withdrawal's reason is. `needs_you_item_id` points at the Needs you item that asks the person.
 */
export const agentQuestionTable = pgTable(
  'agent_question',
  {
    id: uuid('id').primaryKey(),
    reportedBy: uuid('reported_by')
      .notNull()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    sessionId: text('session_id').notNull(),
    agentId: text('agent_id'),
    needsYouItemId: uuid('needs_you_item_id').references(
      () => needsYouItemTable.id,
      { onDelete: 'set null' },
    ),
    message: jsonb('message').$type<AgentQuestion>().notNull(),
    status: text('status', { enum: agentQuestionStatuses })
      .notNull()
      .default('open'),
    answer: jsonb('answer').$type<AgentAnswer>(),
    answeredIn: text('answered_in', { enum: agentQuestionAnsweredIns }),
    answeredByUserId: uuid('answered_by_user_id').references(
      () => userTable.id,
      { onDelete: 'set null' },
    ),
    openedAt: timestamp('opened_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => [
    index('agent_question_pending_idx')
      .on(table.reportedBy, table.status, table.openedAt)
      .where(sql`${table.status} in ('open', 'answered')`),
    check(
      'agent_question_status_check',
      sql`${table.status} in ('open', 'answered', 'delivered', 'withdrawn', 'cancelled')`,
    ),
    check(
      'agent_question_answered_in_check',
      sql`${table.answeredIn} in ('dash', 'terminal')`,
    ),
    ServiceProfileRowPolicies.serviceProfileRowPolicy(
      'agent_question_workspace',
      table.reportedBy,
      sql`(${table.needsYouItemId} IS NULL OR ${RowPolicies.parentInWorkspace({
        through: table.needsYouItemId,
        parent: needsYouItemTable,
        parentKey: needsYouItemTable.id,
      })})`,
    ),
  ],
).enableRLS();
