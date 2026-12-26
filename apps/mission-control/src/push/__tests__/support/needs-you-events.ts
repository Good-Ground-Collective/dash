import { z } from 'zod';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { QuestionClosedEvent } from '#src/questions/contracts/question-closed-event.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export type EventData = z.infer<ReturnType<typeof z.json>>;

export const reporterId = '00000000-0000-4000-8000-0000000000b1';

/** `needs-you.*` live events for a person, as the modules that open and resolve items publish them. */
export class NeedsYouEvents {
  static readonly WHOLE_WORKSPACE = {
    kind: 'workspace',
    workspaceId: foundingWorkspaceId,
  } as const;

  /** An open `needs_input` item, with `item` laid over it. */
  static needsInput(item: Partial<AgentNeedsYouItem> = {}): EventData {
    return z.json().parse(NeedsYouEvents.item(item));
  }

  /** An open item whose newest ask is a permission ask to run `tool` with `command`, as a question announcement carries it. */
  static permissionAsk(props: {
    questionId?: string;
    tool?: string;
    command?: string;
    item?: Partial<AgentNeedsYouItem> | undefined;
  }): EventData {
    return NeedsYouEvents.asking({
      item: props.item,
      asks: [NeedsYouEvents.permissionAskOf(props)],
    });
  }

  /** One permission entry of an item's `asks`. */
  static permissionAskOf(props: {
    questionId?: string;
    tool?: string;
    command?: string;
  }): EventData {
    return {
      questionId: props.questionId ?? crypto.randomUUID(),
      permission: {
        tool: props.tool ?? 'Bash',
        command: props.command ?? 'pnpm test',
        cwd: '/work/dash',
        expiresAt: '2026-11-27T09:45:00Z',
      },
    };
  }

  /** An open item carrying `asks`, the open questions an announcement lists newest first. */
  static asking(props: {
    asks: EventData[];
    item?: Partial<AgentNeedsYouItem> | undefined;
  }): EventData {
    return z
      .json()
      .parse({ ...NeedsYouEvents.item(props.item), asks: props.asks });
  }

  /** The same item as the contract types it, for repositories that store it. */
  static item(item: Partial<AgentNeedsYouItem> = {}): AgentNeedsYouItem {
    return {
      id: crypto.randomUUID(),
      reportedBy: reporterId,
      sessionId: 'session-1',
      agentId: null,
      kind: 'needs_input',
      question: { text: 'Which database should the migration target?' },
      where: {
        harness: 'claude-code',
        machine: 'studio-mac',
        benchId: 'studio-mac',
        reporterName: 'Studio Mac',
        hue: 'blue',
      },
      sessionSummary: null,
      openedAt: '2026-11-27T09:30:00.000Z',
      resolvedAt: null,
      ...item,
    };
  }

  /** Open items of the kinds that are never pushed, each with why it is quiet. */
  static silentItems(): { reason: string; data: EventData }[] {
    return [
      {
        reason: 'a due Jira issue, since a sync can open dozens at once',
        data: {
          id: crypto.randomUUID(),
          kind: 'jira_due_issue',
          issue: {
            key: 'DL-10',
            summary: 'Draft the synthetic report',
            url: 'https://example.atlassian.net/browse/DL-10',
            dueDate: '2026-11-27',
          },
        },
      },
      {
        reason:
          'a session that stopped responding, which the Agents page shows',
        data: NeedsYouEvents.needsInput({ kind: 'stopped_responding' }),
      },
      {
        reason: 'an artifact an agent made without a question, which is quiet',
        data: {
          id: crypto.randomUUID(),
          kind: 'artifact_to_look_at',
          artifactId: crypto.randomUUID(),
          title: 'Synthetic mockup',
          thumbnailUrl: null,
          agentName: 'Synthetic agent',
        },
      },
    ];
  }

  static opened(props: {
    userId: string;
    data: EventData;
    workspaceId?: string;
  }): LiveEvent {
    return NeedsYouEvents.event({ type: 'needs-you.opened', ...props });
  }

  static resolved(props: { userId: string; data: EventData }): LiveEvent {
    return NeedsYouEvents.event({ type: 'needs-you.resolved', ...props });
  }

  /** The `question.closed` event for a question answered in Dash. */
  static questionClosed(props: {
    userId: string;
    questionId: string;
    needsYouItemId?: string | null;
  }): LiveEvent {
    return QuestionClosedEvent.of({
      userId: props.userId,
      workspaceId: foundingWorkspaceId,
      questionId: props.questionId,
      sessionId: 'session-1',
      needsYouItemId: props.needsYouItemId ?? null,
      outcome: 'answered',
      answeredIn: 'dash',
      reason: null,
    });
  }

  private static event(props: {
    type: string;
    userId: string;
    data: EventData;
    workspaceId?: string;
  }): LiveEvent {
    return {
      type: props.type,
      audience: {
        kind: 'person',
        userId: props.userId,
        workspaceId: props.workspaceId ?? foundingWorkspaceId,
      },
      data: props.data,
    };
  }
}
