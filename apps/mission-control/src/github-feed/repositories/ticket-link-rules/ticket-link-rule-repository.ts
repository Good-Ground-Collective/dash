import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type {
  TicketLinkRule,
  TicketLinkRuleDraft,
} from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';
import { ticketLinkRuleTable } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rules-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The ticket link rules each GitHub connection has. */
export interface TicketLinkRuleRepository {
  /** The connection's rules, oldest first. */
  listFor(props: { connectionId: string }): Promise<TicketLinkRule[]>;
  /** The saved rule, or null when the connection already has a rule for that prefix. */
  add(
    props: { connectionId: string } & TicketLinkRuleDraft,
  ): Promise<TicketLinkRule | null>;
  /** Whether the connection had that rule. */
  remove(props: { connectionId: string; ruleId: string }): Promise<boolean>;
  /** Whether `userId` made the GitHub connection, whether it is an installation or a guest token. */
  madeBy(props: { connectionId: string; userId: string }): Promise<boolean>;
}

export class DrizzleTicketLinkRuleRepository implements TicketLinkRuleRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async listFor(props: { connectionId: string }): Promise<TicketLinkRule[]> {
    return this.database.orm
      .select({
        id: ticketLinkRuleTable.id,
        prefix: ticketLinkRuleTable.prefix,
        urlTemplate: ticketLinkRuleTable.urlTemplate,
      })
      .from(ticketLinkRuleTable)
      .where(eq(ticketLinkRuleTable.connectionId, props.connectionId))
      .orderBy(
        asc(ticketLinkRuleTable.createdAt),
        asc(ticketLinkRuleTable.prefix),
      );
  }

  async add(
    props: { connectionId: string } & TicketLinkRuleDraft,
  ): Promise<TicketLinkRule | null> {
    const rows = await this.database.orm
      .insert(ticketLinkRuleTable)
      .values({
        connectionId: props.connectionId,
        prefix: props.prefix,
        urlTemplate: props.urlTemplate,
      })
      .onConflictDoNothing()
      .returning({
        id: ticketLinkRuleTable.id,
        prefix: ticketLinkRuleTable.prefix,
        urlTemplate: ticketLinkRuleTable.urlTemplate,
      });

    return rows[0] ?? null;
  }

  async remove(props: {
    connectionId: string;
    ruleId: string;
  }): Promise<boolean> {
    const rows = await this.database.orm
      .delete(ticketLinkRuleTable)
      .where(
        and(
          eq(ticketLinkRuleTable.id, props.ruleId),
          eq(ticketLinkRuleTable.connectionId, props.connectionId),
        ),
      )
      .returning({ id: ticketLinkRuleTable.id });

    return rows.length > 0;
  }

  async madeBy(props: {
    connectionId: string;
    userId: string;
  }): Promise<boolean> {
    const rows = await this.database.orm
      .select({ id: connectionTable.id })
      .from(connectionTable)
      .where(
        and(
          eq(connectionTable.id, props.connectionId),
          eq(connectionTable.provider, 'github'),
          eq(connectionTable.connectedBy, props.userId),
        ),
      );
    return rows.length > 0;
  }
}
