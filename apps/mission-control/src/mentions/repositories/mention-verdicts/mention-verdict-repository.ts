import {
  and,
  desc,
  eq,
  gte,
  type InferSelectModel,
  type SQL,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';

import type {
  MentionFallbackReason,
  MentionVerdict,
  MentionVerdictOverride,
} from '#src/mentions/contracts/mention-verdict.ts';
import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import { MentionRows } from '#src/mentions/repositories/mentions/mention-rows.ts';
import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import {
  DueMentionQuery,
  type PendingMention,
} from '#src/mentions/repositories/mention-verdicts/due-mention-query.ts';
import { mentionVerdictTable } from '#src/mentions/repositories/mention-verdicts/mention-verdicts-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleMentionVerdictRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** What judging a mention came to, as it is stored. */
export type NewMentionVerdict =
  | {
      outcome: 'classified';
      actionableProbability: number;
      urgencyScore: number;
      urgency: number;
      urgencyProbabilities: number[] | null;
      model: string;
      decidedAt: Date;
    }
  | {
      outcome: 'unclassified';
      fallbackReason: MentionFallbackReason;
      decidedAt: Date;
    };

/** A mention with what the classifier made of it. */
export interface JudgedMention {
  mention: StoredMention;
  verdict: MentionVerdict;
}

export interface MentionVerdictRepository {
  /**
   * The mentions still to judge, at most `limit`: those never judged or edited since being judged
   * first, then the ones tried longest ago. A mention that failed waits twice as long after each
   * failure and is given up on after `maxFailedAttempts`; one shown unjudged for want of a key or
   * budget waits 30 minutes. With `retryUnjudged` off, every mention that already has a verdict is
   * left alone. A mention of someone who is not in its workspace is not due.
   */
  pending(props: {
    limit: number;
    maxFailedAttempts: number;
    retryUnjudged: boolean;
    now: Date;
  }): Promise<PendingMention[]>;
  /** Keeps what judging the mention came to and answers the verdict, with the person's override as it stood. A failed call counts as an attempt unless the stored verdict was decided at the same moment, which is the same judgment settled again; a judged one clears the count, and a mention shown unjudged leaves it. */
  settle(props: {
    workspaceId: string;
    mentionId: string;
    verdict: NewMentionVerdict;
  }): Promise<MentionVerdict>;
  /** The verdict of a mention, or `null` when it has none. */
  find(props: {
    workspaceId: string;
    mentionId: string;
  }): Promise<MentionVerdict | null>;
  /** Records the person's decision on one of their own judged mentions in the workspace, or clears it with `null`, and answers the mention with its verdict. `null` when they hold no such mention there or it has no verdict yet. */
  override(props: {
    userId: string;
    workspaceId: string;
    mentionId: string;
    override: MentionVerdictOverride | null;
    at: Date;
  }): Promise<JudgedMention | null>;
  /** The person's newest judged mentions in the workspace, at most `limit`, shown or not. */
  recent(props: {
    userId: string;
    workspaceId: string;
    limit: number;
  }): Promise<JudgedMention[]>;
  /** The person's mentions in the workspace decided at or after `since`, shown or not, the most recent decision first, at most `limit`. A decision is the person's override when they made one, else the classifier's judgment. */
  decidedSince(props: {
    userId: string;
    workspaceId: string;
    since: Date;
    limit: number;
  }): Promise<JudgedMention[]>;
}

export class DrizzleMentionVerdictRepository implements MentionVerdictRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleMentionVerdictRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleMentionVerdictRepositoryPropsSchema.parse(props).database;
  }

  async pending(props: {
    limit: number;
    maxFailedAttempts: number;
    retryUnjudged: boolean;
    now: Date;
  }): Promise<PendingMention[]> {
    return DueMentionQuery.due({ database: this.database, ...props });
  }

  async settle(props: {
    workspaceId: string;
    mentionId: string;
    verdict: NewMentionVerdict;
  }): Promise<MentionVerdict> {
    const { verdict } = props;
    const judged = verdict.outcome === 'classified';
    const failed =
      verdict.outcome === 'unclassified' && verdict.fallbackReason === 'failed';
    const values = {
      mentionId: props.mentionId,
      outcome: verdict.outcome,
      fallbackReason: judged ? null : verdict.fallbackReason,
      actionableProbability: judged ? verdict.actionableProbability : null,
      urgencyScore: judged ? verdict.urgencyScore : null,
      urgency: judged ? verdict.urgency : null,
      urgencyProbabilities: judged ? verdict.urgencyProbabilities : null,
      model: judged ? verdict.model : null,
      decidedAt: verdict.decidedAt,
    };

    const attempts = judged
      ? sql`0`
      : failed
        ? sql`case when ${mentionVerdictTable.decidedAt} is distinct from excluded.decided_at then ${mentionVerdictTable.attempts} + 1 else ${mentionVerdictTable.attempts} end`
        : sql`${mentionVerdictTable.attempts}`;
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(mentionVerdictTable)
        .values({ ...values, attempts: failed ? 1 : 0 })
        .onConflictDoUpdate({
          target: mentionVerdictTable.mentionId,
          set: { ...values, attempts },
        })
        .returning(),
    );
    if (row === undefined) {
      throw new TypeError('A verdict upsert answered no row');
    }
    return DrizzleMentionVerdictRepository.verdictOf(row);
  }

  async find(props: {
    workspaceId: string;
    mentionId: string;
  }): Promise<MentionVerdict | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(mentionVerdictTable)
        .where(eq(mentionVerdictTable.mentionId, props.mentionId)),
    );
    return row === undefined
      ? null
      : DrizzleMentionVerdictRepository.verdictOf(row);
  }

  async override(props: {
    userId: string;
    workspaceId: string;
    mentionId: string;
    override: MentionVerdictOverride | null;
    at: Date;
  }): Promise<JudgedMention | null> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const [owned] = await tx
        .select({ id: mentionTable.id })
        .from(mentionTable)
        .where(
          and(
            eq(mentionTable.id, props.mentionId),
            DrizzleMentionVerdictRepository.heldIn(props),
          ),
        );
      if (owned === undefined) {
        return null;
      }

      const updated = await tx
        .update(mentionVerdictTable)
        .set({
          override: props.override,
          overriddenAt: props.override === null ? null : props.at,
        })
        .where(eq(mentionVerdictTable.mentionId, props.mentionId))
        .returning({ mentionId: mentionVerdictTable.mentionId });
      if (updated.length === 0) {
        return null;
      }

      const [judged] = await this.judged(tx, {
        where: eq(mentionTable.id, props.mentionId),
        limit: 1,
      });
      return judged ?? null;
    });
  }

  async recent(props: {
    userId: string;
    workspaceId: string;
    limit: number;
  }): Promise<JudgedMention[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.judged(tx, {
        where: DrizzleMentionVerdictRepository.heldIn(props),
        limit: props.limit,
      }),
    );
  }

  async decidedSince(props: {
    userId: string;
    workspaceId: string;
    since: Date;
    limit: number;
  }): Promise<JudgedMention[]> {
    const decided = sql`coalesce(${mentionVerdictTable.overriddenAt}, ${mentionVerdictTable.decidedAt})`;
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.judged(tx, {
        where: and(
          DrizzleMentionVerdictRepository.heldIn(props),
          gte(decided, props.since),
        ),
        limit: props.limit,
        order: [desc(decided), desc(mentionTable.id)],
      }),
    );
  }

  private async judged(
    executor: DatabaseExecutor,
    props: { where: SQL | undefined; limit: number; order?: SQL[] },
  ): Promise<JudgedMention[]> {
    const {
      where,
      limit,
      order = [desc(mentionTable.mentionedAt), desc(mentionTable.id)],
    } = props;
    const rows = await executor
      .select({ mention: mentionTable, verdict: mentionVerdictTable })
      .from(mentionVerdictTable)
      .innerJoin(
        mentionTable,
        eq(mentionTable.id, mentionVerdictTable.mentionId),
      )
      .where(where)
      .orderBy(...order)
      .limit(limit);
    return rows.map((row) => ({
      mention: MentionRows.stored(row.mention),
      verdict: DrizzleMentionVerdictRepository.verdictOf(row.verdict),
    }));
  }

  private static heldIn(props: {
    userId: string;
    workspaceId: string;
  }): SQL | undefined {
    return and(
      eq(mentionTable.workspaceId, props.workspaceId),
      eq(mentionTable.userId, props.userId),
    );
  }

  private static verdictOf(
    row: InferSelectModel<typeof mentionVerdictTable>,
  ): MentionVerdict {
    return { ...row };
  }
}
