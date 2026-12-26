import { isDeepStrictEqual } from 'node:util';

import { and, eq, exists, isNull, notExists } from 'drizzle-orm';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { needsYouItemDismissalTable } from '#src/agents/repositories/needs-you-item-dismissals/needs-you-item-dismissal-table.ts';
import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-asks.ts';
import { NeedsYouItemResolving } from '#src/agents/repositories/needs-you-items/needs-you-item-resolving.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** What clearing an item from a person's Needs you did: `recorded` it newly, found it `already` cleared, or left it because a mailbox question is `asked` on it. */
export type DismissalOutcome = 'recorded' | 'already' | 'asked';

/** Which request of a session or subagent a heartbeat asking `question` may supersede, as dismissed by `userId`, on `transaction` when given. */
export interface DismissedRequestScope {
  reportedBy: string;
  sessionId: string;
  agentId: string | null;
  question: AgentHeartbeatQuestion | null;
  userId: string;
  transaction?: DatabaseExecutor | undefined;
}

/** Clearing an item from one person's Needs you. */
export class NeedsYouItemDismissals {
  /** Records that each of `userIds` cleared the item, and answers `recorded` when that is new for any of them, `already` when they all had, and `asked` with nothing recorded when a mailbox question is open and linked to the item. The item row is locked `FOR UPDATE` first, as the question linker locks it, so a question being linked waits for this to finish and no question is linked between the check and the insert. `executor` must be a transaction for the lock to hold until the insert. */
  static async record(props: {
    executor: DatabaseExecutor;
    id: string;
    userIds: readonly string[];
  }): Promise<DismissalOutcome> {
    await props.executor
      .select({ id: needsYouItemTable.id })
      .from(needsYouItemTable)
      .where(eq(needsYouItemTable.id, props.id))
      .for('update');
    if (await NeedsYouItemAsks.hasOpen(props)) {
      return 'asked';
    }
    const rows = await props.executor
      .insert(needsYouItemDismissalTable)
      .values(props.userIds.map((userId) => ({ userId, itemId: props.id })))
      .onConflictDoNothing()
      .returning({ itemId: needsYouItemDismissalTable.itemId });
    return rows.length > 0 ? 'recorded' : 'already';
  }

  /** Resolves as `answered` the open request of the session or subagent that `userId` dismissed, when it asked something other than `question` and has no open mailbox question linked to it, and answers it. The row is locked `FOR UPDATE` first, so a mailbox question being linked to it waits and then finds it resolved. */
  static async supersede(
    props: DismissedRequestScope & { executor: DatabaseExecutor },
  ): Promise<AgentNeedsYouItem[]> {
    const { executor } = props;
    const [row] = await executor
      .select({
        id: needsYouItemTable.id,
        question: needsYouItemTable.question,
      })
      .from(needsYouItemTable)
      .where(
        and(
          NeedsYouItemResolving.oneOf(props),
          eq(needsYouItemTable.kind, 'needs_input'),
          isNull(needsYouItemTable.resolvedAt),
          exists(
            executor
              .select({ itemId: needsYouItemDismissalTable.itemId })
              .from(needsYouItemDismissalTable)
              .where(
                and(
                  eq(needsYouItemDismissalTable.itemId, needsYouItemTable.id),
                  eq(needsYouItemDismissalTable.userId, props.userId),
                ),
              ),
          ),
          notExists(
            executor
              .select({ id: agentQuestionTable.id })
              .from(agentQuestionTable)
              .where(
                and(
                  eq(agentQuestionTable.needsYouItemId, needsYouItemTable.id),
                  eq(agentQuestionTable.status, 'open'),
                ),
              ),
          ),
        ),
      )
      .for('update');
    if (row === undefined) {
      return [];
    }
    if (NeedsYouItemDismissals.sameQuestion(row.question, props.question)) {
      return [];
    }

    return NeedsYouItemResolving.open({
      executor,
      scope: eq(needsYouItemTable.id, row.id),
      reason: 'answered',
    });
  }

  /** Whether two heartbeat questions say the same thing, as stored JSON reads back. */
  static sameQuestion(
    stored: AgentHeartbeatQuestion | null,
    heard: AgentHeartbeatQuestion | null,
  ): boolean {
    return isDeepStrictEqual(
      stored,
      heard === null ? null : JSON.parse(JSON.stringify(heard)),
    );
  }
}
