import type { InferSelectModel } from 'drizzle-orm';
import { z } from 'zod';

import type {
  NeedsYouItem,
  NeedsYouWhere,
} from '#src/agents/contracts/needs-you-item.ts';
import {
  type agentSessionTable,
  parentAgentId,
} from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import type { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';

type NeedsYouItemRow = InferSelectModel<typeof needsYouItemTable>;
type SessionRow = InferSelectModel<typeof agentSessionTable>;

const storedAgentIdSchema = z
  .string()
  .transform((agentId) => (agentId === parentAgentId ? null : agentId));

/** Items as `needs_you_item` rows, and back. */
export class NeedsYouItemRows {
  static agentId(agentId: string | null): string {
    return agentId ?? parentAgentId;
  }

  /** Where a session's own row says its agent runs, or `null` when it has no such row. */
  static where(session: SessionRow | undefined): NeedsYouWhere | null {
    if (session === undefined) return null;
    return {
      harness: session.harness,
      machine: session.machine,
      benchId: session.benchId,
      reporterName: session.reporterName,
    };
  }

  static item(row: NeedsYouItemRow, session?: SessionRow): NeedsYouItem {
    return {
      id: row.id,
      reportedBy: row.reportedBy,
      sessionId: row.sessionId,
      agentId: storedAgentIdSchema.parse(row.agentId),
      kind: row.kind,
      question: row.question,
      where: NeedsYouItemRows.where(session),
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }
}
