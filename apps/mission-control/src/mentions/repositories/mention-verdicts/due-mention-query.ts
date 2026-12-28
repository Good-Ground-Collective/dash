import { and, desc, eq, sql } from 'drizzle-orm';

import { MentionRetryRule } from '#src/mentions/definitions/mention-retry-rule/mention-retry-rule.ts';
import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import { mentionVerdictTable } from '#src/mentions/repositories/mention-verdicts/mention-verdicts-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** A mention still to judge, and the workspace to judge it in. */
export interface PendingMention {
  mentionId: string;
  workspaceId: string;
}

/** Which mentions are still to judge, and when each is due to be tried again. */
export class DueMentionQuery {
  /**
   * The mentions still to judge, at most `limit`: those never judged or edited since being judged
   * first, then the ones tried longest ago. A mention that failed waits twice as long after each
   * failure, starting at 10 minutes, and is given up on after `maxFailedAttempts`. One shown
   * unjudged for want of a key or budget waits 30 minutes. With `retryUnjudged` off, every mention
   * that already has a verdict is left alone, except one edited since it was judged. A mention of
   * someone who is not in its workspace waits until they are.
   */
  static async due(props: {
    database: Database;
    limit: number;
    maxFailedAttempts: number;
    retryUnjudged: boolean;
    now: Date;
  }): Promise<PendingMention[]> {
    const verdict = mentionVerdictTable;
    const fresh = sql`(${verdict.mentionId} is null or ${verdict.outcome} = 'classified')`;
    const retry = sql`(${fresh}
      or (${verdict.fallbackReason} = 'failed'
        and ${verdict.attempts} < ${props.maxFailedAttempts}
        and ${verdict.decidedAt} <= ${props.now}::timestamptz - make_interval(mins => ${MentionRetryRule.FAILED_RETRY_MINUTES} * power(2, ${verdict.attempts})::int))
      or (${verdict.fallbackReason} in ('not_configured', 'budget_reached')
        and ${verdict.decidedAt} <= ${props.now}::timestamptz - make_interval(mins => ${MentionRetryRule.UNJUDGED_RETRY_MINUTES})))`;

    return props.database.system
      .select({
        mentionId: mentionTable.id,
        workspaceId: mentionTable.workspaceId,
      })
      .from(mentionTable)
      .innerJoin(
        workspaceMemberTable,
        and(
          eq(workspaceMemberTable.workspaceId, mentionTable.workspaceId),
          eq(workspaceMemberTable.userId, mentionTable.userId),
        ),
      )
      .leftJoin(verdict, eq(verdict.mentionId, mentionTable.id))
      .where(
        and(
          sql`${mentionTable.classifiedAt} is null`,
          props.retryUnjudged ? retry : fresh,
        ),
      )
      .orderBy(
        sql`${verdict.decidedAt} asc nulls first`,
        desc(mentionTable.mentionedAt),
      )
      .limit(props.limit);
  }
}
