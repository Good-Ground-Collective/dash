import type { z } from 'zod';

import {
  LentClaudeTokenWorld,
  lentClaudeTokenWorldPropsSchema,
} from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';
import type { ClaudeTokenRunReports } from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  type ClaudeTokenWaits,
  SelectionClaudeTokenWaits,
} from '#src/tasks/services/claude-token-waits/claude-token-waits.ts';

const taskClaudeTokensPropsSchema = lentClaudeTokenWorldPropsSchema.pick({
  store: true,
});

/** Ada's tokens, lent and not, as a task world uses them. */
export class TaskClaudeTokens extends LentClaudeTokenWorld {
  readonly waits: ClaudeTokenWaits;
  /** What a bench's task queue asks about tokens. */
  readonly queueServices: {
    tokenWaits: ClaudeTokenWaits;
    tokenRunReports: ClaudeTokenRunReports;
  };

  constructor(props: z.input<typeof taskClaudeTokensPropsSchema>) {
    super({
      ...taskClaudeTokensPropsSchema.parse(props),
      ownerUserId: taskIds.ada,
    });
    this.waits = new SelectionClaudeTokenWaits({ selection: this.selection });
    this.queueServices = {
      tokenWaits: this.waits,
      tokenRunReports: this.runReports,
    };
  }

  /** Gives each of the people a token of their own, which their tasks with no agent run on; Ada and Grace unless said. */
  async holdOwnTokens(
    userIds: readonly string[] = [taskIds.ada, taskIds.grace],
  ): Promise<void> {
    for (const ownerUserId of userIds) {
      await this.hold({ ownerUserId });
    }
  }

  /** Chooses as a claim does, for the tasks held in memory, which have no transaction. */
  chooseFor(props: { task: Task; now: Date }): Promise<string | null> {
    const { task, now } = props;
    const asked = {
      // SAFETY: the in-memory tokens never read the transaction they are handed.
      transaction: {} as Transaction,
      starterUserId: task.ownerUserId,
      now,
    };
    return task.agentId === null
      ? this.selection.chooseOwn({ ...asked, workspaceId: task.workspaceId })
      : this.selection.choose({
          ...asked,
          agentProfileId: task.agentId,
          preferredTokenId: task.claudeTokenPinId,
        });
  }
}
