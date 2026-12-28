import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

const drizzleAgentQuestionLinkPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The questions linked to a Needs you item. */
export interface AgentQuestionLinkRepository {
  /** The question with this id when the Needs you item asks it, or `null` when it does not exist or is linked to another item. */
  findLinked(props: {
    id: string;
    needsYouItemId: string;
    workspaceId: string;
  }): Promise<AgentQuestionRecord | null>;
  /** Whether any question linked to the Needs you item is still open. Runs on `transaction` when given. */
  hasOpenForNeedsYouItem(props: {
    needsYouItemId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<boolean>;
}

export class DrizzleAgentQuestionLinkRepository implements AgentQuestionLinkRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleAgentQuestionLinkPropsSchema>) {
    this.database = drizzleAgentQuestionLinkPropsSchema.parse(props).database;
  }

  async findLinked(props: {
    id: string;
    needsYouItemId: string;
    workspaceId: string;
  }): Promise<AgentQuestionRecord | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(agentQuestionTable)
        .where(
          and(
            eq(agentQuestionTable.id, props.id),
            eq(agentQuestionTable.needsYouItemId, props.needsYouItemId),
          ),
        ),
    );
    return row === undefined ? null : AgentQuestionRows.record(row);
  }

  async hasOpenForNeedsYouItem(props: {
    needsYouItemId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<boolean> {
    const rows = await (props.transaction ?? this.database.system)
      .select({ id: agentQuestionTable.id })
      .from(agentQuestionTable)
      .where(
        and(
          eq(agentQuestionTable.needsYouItemId, props.needsYouItemId),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }
}
