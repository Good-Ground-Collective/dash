import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  lte,
  or,
  type SQL,
  TransactionRollbackError,
} from 'drizzle-orm';
import { z } from 'zod';

import type { RevokedLoan } from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleRevokedRunRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

interface RevokedTokens {
  claudeTokenIds: readonly string[];
  loan?: RevokedLoan | undefined;
}

/** Which held runs of a revocation, and until when they were claimed. */
interface RevokedRuns {
  now: Date;
  transaction?: Transaction | undefined;
  claimedBy?: Date | undefined;
}

/**
 * Marks the held runs that hold a revoked credential. Each method answers the tasks it newly marked,
 * and takes the tasks it marks in id order, so revocations over the same tasks cannot deadlock.
 */
export interface RevokedRunRepository {
  /**
   * Marks the held runs on the tokens, only those of `loan`'s agent and lender when given. Until
   * `transaction` ends it holds the tasks that removing the tokens would write to, or the runs on
   * them when unlent, and then the token rows: tasks before tokens, as a claim takes them, so the
   * two cannot deadlock. A claim that put another task on a token meanwhile is waited for and
   * marked too.
   */
  markOnTokens(
    props: RevokedTokens & { transaction: Transaction; now: Date },
  ): Promise<Task[]>;
  /** Marks the person's held runs with no agent. */
  markPersonal(props: RevokedRuns & { userId: string }): Promise<Task[]>;
  /** Marks the agent's held runs. */
  markOfAgent(props: RevokedRuns & { agentProfileId: string }): Promise<Task[]>;
}

export class DrizzleRevokedRunRepository implements RevokedRunRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleRevokedRunRepositoryPropsSchema>) {
    this.database =
      drizzleRevokedRunRepositoryPropsSchema.parse(props).database;
  }

  async markOnTokens(
    props: RevokedTokens & { transaction: Transaction; now: Date },
  ): Promise<Task[]> {
    await this.holdTasksThenTokens(props);
    return this.mark(
      and(
        inArray(taskTable.claudeTokenId, [...props.claudeTokenIds]),
        DrizzleRevokedRunRepository.ofLoan(props.loan),
      ),
      { transaction: props.transaction, now: props.now },
    );
  }

  markPersonal(props: RevokedRuns & { userId: string }): Promise<Task[]> {
    return this.mark(
      and(
        eq(taskTable.ownerUserId, props.userId),
        isNull(taskTable.agentProfileId),
      ),
      props,
    );
  }

  markOfAgent(
    props: RevokedRuns & { agentProfileId: string },
  ): Promise<Task[]> {
    return this.mark(eq(taskTable.agentProfileId, props.agentProfileId), props);
  }

  /** Holds the tasks in id order and then marks them, in one transaction. */
  private async mark(
    which: SQL | undefined,
    props: RevokedRuns,
  ): Promise<Task[]> {
    return (props.transaction ?? this.database.system).transaction(
      async (transaction) => {
        const held = await transaction
          .select({ id: taskTable.id })
          .from(taskTable)
          .where(
            and(
              which,
              inArray(taskTable.state, heldTaskStates),
              isNull(taskTable.credentialsRevokedAt),
              props.claimedBy && lte(taskTable.claimedAt, props.claimedBy),
            ),
          )
          .orderBy(asc(taskTable.id))
          .for('no key update');
        const rows = await transaction
          .update(taskTable)
          .set({ credentialsRevokedAt: props.now })
          .where(
            inArray(
              taskTable.id,
              held.map(({ id }) => id),
            ),
          )
          .returning();
        return rows.map((row) => TaskRows.task(row));
      },
    );
  }

  /**
   * Holds the tasks and then the tokens, under a savepoint. A task that reached a token while its
   * claim held that token is not among those held, and holding it now would take a task after a
   * token, so both are given up and taken again.
   */
  private async holdTasksThenTokens(
    props: RevokedTokens & { transaction: Transaction },
  ): Promise<void> {
    for (;;) {
      try {
        await props.transaction.transaction(async (attempt) => {
          const held = await this.writtenTo(attempt, props).for(
            'no key update',
          );
          await attempt
            .select({ id: claudeTokenTable.id })
            .from(claudeTokenTable)
            .where(inArray(claudeTokenTable.id, [...props.claudeTokenIds]))
            .orderBy(asc(claudeTokenTable.id))
            .for(props.loan === undefined ? 'update' : 'no key update');

          const heldIds = new Set(held.map(({ id }) => id));
          const now = await this.writtenTo(attempt, props);
          if (now.some(({ id }) => !heldIds.has(id))) {
            attempt.rollback();
          }
        });
        return;
      } catch (error) {
        if (!(error instanceof TransactionRollbackError)) {
          throw error;
        }
      }
    }
  }

  /** Unlending writes only to the runs it marks. Removing also clears the token from every task that names it. */
  private writtenTo(transaction: Transaction, props: RevokedTokens) {
    const tokenIds = [...props.claudeTokenIds];
    const tasks =
      props.loan === undefined
        ? or(
            inArray(taskTable.claudeTokenId, tokenIds),
            inArray(taskTable.claudeTokenPinId, tokenIds),
          )
        : and(
            inArray(taskTable.claudeTokenId, tokenIds),
            inArray(taskTable.state, heldTaskStates),
            DrizzleRevokedRunRepository.ofLoan(props.loan),
          );
    return transaction
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(tasks)
      .orderBy(asc(taskTable.id));
  }

  private static ofLoan(loan: RevokedLoan | undefined): SQL | undefined {
    return (
      loan &&
      and(
        eq(taskTable.agentProfileId, loan.agentProfileId),
        eq(taskTable.ownerUserId, loan.lenderUserId),
      )
    );
  }
}
