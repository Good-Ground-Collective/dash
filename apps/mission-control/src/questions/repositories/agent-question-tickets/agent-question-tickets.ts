import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { AgentQuestionTicketMatch } from '#src/questions/contracts/agent-question-ticket-match.ts';
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** Trailing whitespace, which `TicketRef.of` trims before it matches. */
const trailingWhitespace = String.raw`\s+$`;

const drizzleAgentQuestionTicketsPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The questions agents ask about tickets. */
export interface AgentQuestionTickets {
  /** The open questions asked by accounts of `workspaceId` whose `links.ticket` is one of `refs` (see `TicketRef`), newest first. A held question, which has no Needs you item until its artifact is released, is left out: nothing asks anyone yet. */
  openForTicketRefs(props: {
    workspaceId: string;
    refs: ReadonlySet<string>;
  }): Promise<AgentQuestionTicketMatch[]>;
  /** The ids among `questionIds` of open questions asked by accounts of `workspaceId` that a Needs you item asks, which are the ones Studio and the sheet can open. */
  openAmong(props: {
    workspaceId: string;
    questionIds: readonly string[];
  }): Promise<Set<string>>;
}

export class DrizzleAgentQuestionTickets implements AgentQuestionTickets {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleAgentQuestionTicketsPropsSchema>) {
    this.database =
      drizzleAgentQuestionTicketsPropsSchema.parse(props).database;
  }

  async openForTicketRefs(props: {
    workspaceId: string;
    refs: ReadonlySet<string>;
  }): Promise<AgentQuestionTicketMatch[]> {
    if (props.refs.size === 0) {
      return [];
    }

    const patterns = TicketRef.likePatterns(props.refs);
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ question: agentQuestionTable, reporterName: userTable.name })
        .from(agentQuestionTable)
        .innerJoin(
          serviceProfileTable,
          eq(serviceProfileTable.principalId, agentQuestionTable.reportedBy),
        )
        .innerJoin(userTable, eq(userTable.id, serviceProfileTable.principalId))
        .where(
          and(
            eq(serviceProfileTable.workspaceId, props.workspaceId),
            eq(agentQuestionTable.status, 'open'),
            isNotNull(agentQuestionTable.needsYouItemId),
            sql`regexp_replace(${agentQuestionTable.message}->'payload'->'links'->>'ticket', ${trailingWhitespace}, '') ilike any(${sql.param(patterns)}::text[])`,
          ),
        )
        .orderBy(
          desc(agentQuestionTable.openedAt),
          desc(agentQuestionTable.id),
        ),
    );

    const candidates = rows.map(({ question, reporterName }) => ({
      question: AgentQuestionRows.record(question),
      reporterName,
      ticket: question.message.payload.links?.ticket ?? null,
    }));

    return TicketRef.matching(candidates, props.refs).map(
      ({ question, ref, reporterName }) => ({ question, ref, reporterName }),
    );
  }

  async openAmong(props: {
    workspaceId: string;
    questionIds: readonly string[];
  }): Promise<Set<string>> {
    if (props.questionIds.length === 0) {
      return new Set();
    }
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ id: agentQuestionTable.id })
        .from(agentQuestionTable)
        .innerJoin(
          serviceProfileTable,
          eq(serviceProfileTable.principalId, agentQuestionTable.reportedBy),
        )
        .where(
          and(
            eq(serviceProfileTable.workspaceId, props.workspaceId),
            eq(agentQuestionTable.status, 'open'),
            isNotNull(agentQuestionTable.needsYouItemId),
            inArray(agentQuestionTable.id, [...props.questionIds]),
          ),
        ),
    );
    return new Set(rows.map(({ id }) => id));
  }
}
