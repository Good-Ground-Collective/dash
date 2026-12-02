import type { InferSelectModel } from 'drizzle-orm';
import { z } from 'zod';

import { storedCharacterHueSchema } from '#src/auth/definitions/character-hues/character-hues.ts';
import type {
  AgentNeedsYouItem,
  JiraDueNeedsYouItem,
  MajorBreakNeedsYouItem,
  MentionNeedsYouItem,
  ObjectiveNeedsYouItem,
  NeedsYouSessionSummary,
  NeedsYouWhere,
} from '#src/agents/contracts/needs-you-item.ts';
import {
  type agentSessionTable,
  parentAgentId,
} from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import type { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';

import { NeedsYouItemRowMismatchError } from '#src/agents/repositories/needs-you-items/needs-you-item-row-errors.ts';

type NeedsYouItemRow = InferSelectModel<typeof needsYouItemTable>;
type SessionRow = InferSelectModel<typeof agentSessionTable>;

const storedAgentIdSchema = z
  .string()
  .transform((agentId) => (agentId === parentAgentId ? null : agentId));

/** Items as `needs_you_item` rows, and back. */
export class NeedsYouItemRows {
  static isAgentKind(kind: NeedsYouItemRow['kind']): boolean {
    return kind === 'needs_input' || kind === 'stopped_responding';
  }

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
      hue: storedCharacterHueSchema.parse(source.hue),
    };
  }

  /** What the session's own row last said, or `null` when it has no row or no summary. */
  static sessionSummary(sessions: SessionRow[]): NeedsYouSessionSummary | null {
    const own = sessions.find((row) => row.agentId === parentAgentId);
    if (own?.summary === null || own?.summary === undefined) return null;

    return {
      text: own.summary,
      shortText:
        own.shortSummarySource === own.summary ? own.shortSummary : null,
    };
  }

  static reportedBy(row: NeedsYouItemRow): string {
    if (row.reportedBy === null) throw new NeedsYouItemRowMismatchError(row);
    return row.reportedBy;
  }

  static sessionId(row: NeedsYouItemRow): string {
    if (row.sessionId === null) throw new NeedsYouItemRowMismatchError(row);
    return row.sessionId;
  }

  static objectiveItem(row: NeedsYouItemRow): ObjectiveNeedsYouItem {
    if (row.nodeId === null) throw new NeedsYouItemRowMismatchError(row);
    return {
      id: row.id,
      kind: 'orphaned_objective',
      objective: { nodeId: row.nodeId, title: row.objectiveTitle },
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }

  static jiraDueItem(row: NeedsYouItemRow): JiraDueNeedsYouItem {
    if (
      row.issueKey === null ||
      row.issueSummary === null ||
      row.issueUrl === null ||
      row.issueDueDate === null
    ) {
      throw new NeedsYouItemRowMismatchError(row);
    }
    return {
      id: row.id,
      kind: 'jira_due_issue',
      issue: {
        key: row.issueKey,
        summary: row.issueSummary,
        url: row.issueUrl,
        dueDate: row.issueDueDate,
      },
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }

  static majorBreakItem(row: NeedsYouItemRow): MajorBreakNeedsYouItem {
    if (
      row.breakRepository === null ||
      row.breakWorkflow === null ||
      row.breakBranch === null ||
      row.breakRunNumber === null ||
      row.breakRunUrl === null
    ) {
      throw new NeedsYouItemRowMismatchError(row);
    }
    return {
      id: row.id,
      kind: 'major_break',
      workflow: {
        repository: row.breakRepository,
        name: row.breakWorkflow,
        branch: row.breakBranch,
        runNumber: row.breakRunNumber,
        runUrl: row.breakRunUrl,
      },
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }

  static mentionItem(row: NeedsYouItemRow): MentionNeedsYouItem {
    if (
      row.mentionProvider === null ||
      row.mentionAuthor === null ||
      row.mentionExcerpt === null ||
      row.mentionUrl === null ||
      row.mentionSubject === null ||
      row.mentionUrgency === null
    ) {
      throw new NeedsYouItemRowMismatchError(row);
    }
    return {
      id: row.id,
      kind: 'mention',
      mention: {
        provider: row.mentionProvider,
        author: row.mentionAuthor,
        excerpt: row.mentionExcerpt,
        url: row.mentionUrl,
        subject: row.mentionSubject,
        urgency: row.mentionUrgency,
      },
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }

  static agentItem(
    row: NeedsYouItemRow,
    sessions: SessionRow[],
  ): AgentNeedsYouItem {
    if (
      row.kind === 'orphaned_objective' ||
      row.kind === 'jira_due_issue' ||
      row.kind === 'major_break' ||
      row.kind === 'mention'
    ) {
      throw new NeedsYouItemRowMismatchError(row);
    }
    return {
      id: row.id,
      reportedBy: NeedsYouItemRows.reportedBy(row),
      sessionId: NeedsYouItemRows.sessionId(row),
      agentId: storedAgentIdSchema.parse(row.agentId),
      kind: row.kind,
      question: row.question,
      where: NeedsYouItemRows.where(sessions),
      sessionSummary: NeedsYouItemRows.sessionSummary(sessions),
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
    };
  }
}
