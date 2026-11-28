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

  /** Where a session runs, from its own row, or else from the earliest of its subagents' rows, or `null` when it has none. A subagent's row never supplies `machine`. */
  static where(sessions: SessionRow[]): NeedsYouWhere | null {
    const own = sessions.find((row) => row.agentId === parentAgentId);
    const source =
      own ??
      sessions.toSorted(
        (a, b) =>
          a.startedAt.getTime() - b.startedAt.getTime() ||
          a.agentId.localeCompare(b.agentId),
      )[0];
    if (source === undefined) return null;
    return {
      harness: source.harness,
      machine: own?.machine ?? null,
      benchId: source.benchId,
      reporterName: source.reporterName,
    };
  }

  static item(row: NeedsYouItemRow, sessions: SessionRow[] = []): NeedsYouItem {
    return {
      id: row.id,
      reportedBy: row.reportedBy,
      sessionId: row.sessionId,
      agentId: storedAgentIdSchema.parse(row.agentId),
      kind: row.kind,
      question: row.question,
      where: NeedsYouItemRows.where(sessions),
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }
}
