import type { z } from 'zod';

import {
  LentClaudeTokenWorld,
  lentClaudeTokenWorldPropsSchema,
} from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';
import type { ClaudeTokenRunReports } from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  type ClaudeTokenWaits,
  SelectionClaudeTokenWaits,
} from '#src/tasks/services/claude-token-waits/claude-token-waits.ts';

const taskClaudeTokensPropsSchema = lentClaudeTokenWorldPropsSchema.pick({
  store: true,
});

/** Ada's lent tokens as a task world uses them. */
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

  /** Chooses as a claim does, for the tasks held in memory, which have no transaction. */
  choose(props: {
    agentProfileId: string;
    starterUserId: string;
    preferredTokenId?: string | null;
    now: Date;
  }): Promise<string | null> {
    // SAFETY: the in-memory loans never read the transaction they are handed.
    return this.selection.choose({
      ...props,
      transaction: {} as Transaction,
    });
  }
}
