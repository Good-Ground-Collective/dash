import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';

/**
 * What the classifier made of a stored mention, one row per mention, and what the person
 * decided about it. A judged mention (`classified`) carries the probability that it asks
 * something of the person, the urgency from 1 to 5 and, when the response gave them, the probability of each urgency level, the model and when it was judged. A
 * mention that could not be judged (`unclassified`) says why in `fallback_reason` and counts
 * as shown. A later judgment of an edited mention overwrites the numbers and keeps the
 * person's `override`, so a call they corrected stays corrected. The row goes with its mention.
 */
export const mentionVerdictTable = pgTable(
  'mention_verdict',
  {
    mentionId: uuid('mention_id')
      .primaryKey()
      .references(() => mentionTable.id, { onDelete: 'cascade' }),
    outcome: text('outcome', {
      enum: ['classified', 'unclassified'],
    }).notNull(),
    fallbackReason: text('fallback_reason', {
      enum: ['not_configured', 'budget_reached', 'failed'],
    }),
    actionableProbability: doublePrecision('actionable_probability'),
    urgencyScore: doublePrecision('urgency_score'),
    urgency: integer('urgency'),
    urgencyProbabilities: jsonb('urgency_probabilities').$type<number[]>(),
    model: text('model'),
    attempts: integer('attempts').notNull().default(0),
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull(),
    override: text('override', { enum: ['show', 'hide'] }),
    overriddenAt: timestamp('overridden_at', { withTimezone: true }),
  },
  (table) => [
    check(
      'mention_verdict_outcome_check',
      sql`(${table.outcome} = 'classified' and ${table.actionableProbability} between 0 and 1 and ${table.urgency} between 1 and 5 and ${table.urgencyScore} is not null and ${table.model} is not null and ${table.fallbackReason} is null) or (${table.outcome} = 'unclassified' and ${table.fallbackReason} is not null)`,
    ),
    check(
      'mention_verdict_override_check',
      sql`(${table.override} is null) = (${table.overriddenAt} is null)`,
    ),
    RowPolicies.inheritedRowPolicy('mention_verdict_workspace', {
      through: table.mentionId,
      parent: mentionTable,
      parentKey: mentionTable.id,
    }),
  ],
).enableRLS();
