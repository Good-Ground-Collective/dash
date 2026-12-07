import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { TicketRef } from '#src/objectives/definitions/ticket-refs/ticket-ref.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { AgentQuestionTicketMatch } from '#src/questions/contracts/agent-question-ticket-match.ts';
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

const drizzleAgentQuestionTicketsPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The questions agents ask about tickets. */
export interface AgentQuestionTickets {
  /** The open questions asked by accounts `ownerUserId` owns whose `links.ticket` is one of `refs` (see `TicketRef`), newest first. */
  openForTicketRefs(props: {
    ownerUserId: string;
    refs: ReadonlySet<string>;
  }): Promise<AgentQuestionTicketMatch[]>;
}

export class DrizzleAgentQuestionTickets implements AgentQuestionTickets {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleAgentQuestionTicketsPropsSchema>) {
    this.database =
      drizzleAgentQuestionTicketsPropsSchema.parse(props).database;
  }

  async openForTicketRefs(props: {
    ownerUserId: string;
    refs: ReadonlySet<string>;
  }): Promise<AgentQuestionTicketMatch[]> {
    if (props.refs.size === 0) {
      return [];
    }
    const rows = await this.database.orm
      .select({ question: agentQuestionTable, reporterName: userTable.name })
      .from(agentQuestionTable)
      .innerJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, agentQuestionTable.reportedBy),
      )
      .innerJoin(userTable, eq(userTable.id, serviceProfileTable.principalId))
      .where(
        and(
          eq(serviceProfileTable.ownerUserId, props.ownerUserId),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .orderBy(desc(agentQuestionTable.openedAt), desc(agentQuestionTable.id));
    const candidates = rows.map(({ question, reporterName }) => ({
      question: AgentQuestionRows.record(question),
      reporterName,
      ticket: question.message.payload.links?.ticket ?? null,
    }));

    return TicketRef.matching(candidates, props.refs).map(
      ({ question, ref, reporterName }) => ({ question, ref, reporterName }),
    );
  }
}
