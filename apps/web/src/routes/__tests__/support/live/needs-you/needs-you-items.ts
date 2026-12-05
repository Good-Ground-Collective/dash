import { StubAskItems, type StubNeedsYouAsk } from './stub-ask-items.ts';
import {
  StubMentionItems,
  type StubMentionNeedsYouItem,
} from './stub-mention-items.ts';

const reportedBy = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099';

/** An item about an objective setting that lost its node, not about a session. */
export interface StubObjectiveNeedsYouItem {
  id: string;
  kind: 'orphaned_objective';
  objective: { nodeId: string; title: string | null };
  openedAt: string;
  resolvedAt: string | null;
}

/** An open Jira issue assigned to the viewer that is due by the end of this week. */
export interface StubJiraDueNeedsYouItem {
  id: string;
  kind: 'jira_due_issue';
  issue: { key: string; summary: string; url: string; dueDate: string };
  openedAt: string;
  resolvedAt: string | null;
}

/** A watched workflow failing on its repository's default branch. */
export interface StubMajorBreakNeedsYouItem {
  id: string;
  kind: 'major_break';
  workflow: {
    repository: string;
    name: string;
    branch: string;
    runNumber: number;
    runUrl: string;
  };
  openedAt: string;
  resolvedAt: string | null;
}

export interface StubAgentNeedsYouItem {
  id: string;
  reportedBy: string;
  sessionId: string;
  agentId: string | null;
  kind: 'needs_input' | 'stopped_responding';
  question: {
    text: string;
    options?: { label: string; description?: string }[];
  } | null;
  where: {
    harness: string;
    machine: string | null;
    benchId: string | null;
    reporterName: string;
    hue: string;
  } | null;
  asks?: StubNeedsYouAsk[];
  openedAt: string;
  resolvedAt: string | null;
}

export type StubNeedsYouItem =
  | StubAgentNeedsYouItem
  | StubObjectiveNeedsYouItem
  | StubJiraDueNeedsYouItem
  | StubMajorBreakNeedsYouItem
  | StubMentionNeedsYouItem;

type StubItemWithoutWhere = Omit<StubAgentNeedsYouItem, 'where'>;

const optionsQuestion = {
  text: 'Ship the standards package as 1.1.0 or 2.0.0?',
  options: [
    { label: '1.1.0', description: 'Additive only' },
    { label: '2.0.0' },
  ],
};

export interface StubSession {
  reportedBy: string;
  sessionId: string;
  reporterName: string;
  benchId: string | null;
  harness: string;
  hue: string;
  machine: string | null;
  /** The session stopped responding, so the Agents page lists it as lost. */
  lost?: boolean;
}

/** The items the Needs you stub can hold, by the name tests open them with. */
export class NeedsYouItems {
  static readonly NAMES = [
    'outbox',
    'options',
    'markup',
    'silent',
    'review',
    'stopped',
    'orphan',
    'orphan-untitled',
    'jira-overdue',
    'jira-week',
    'deploy',
    'mention-calm',
    'mention-urgent',
    ...StubAskItems.NAMES,
  ] as const;

  /** The session an item came from, for the items that have one. The rest show without where their agent runs. */
  static sessionOf(
    item:
      | StubObjectiveNeedsYouItem
      | StubJiraDueNeedsYouItem
      | StubMajorBreakNeedsYouItem
      | StubMentionNeedsYouItem
      | Pick<StubAgentNeedsYouItem, 'kind' | 'reportedBy' | 'sessionId'>,
  ): StubSession | null {
    if (
      item.kind === 'orphaned_objective' ||
      item.kind === 'jira_due_issue' ||
      item.kind === 'major_break' ||
      item.kind === 'mention'
    ) {
      return null;
    }
    const asked = StubAskItems.sessionOf(item.sessionId);
    if (asked !== null) return asked;
    const base = { reportedBy: item.reportedBy, sessionId: item.sessionId };
    if (item.sessionId === 'session-outbox-1') {
      return {
        ...base,
        reporterName: 'studio-hooks',
        benchId: 'studio-mini',
        harness: 'claude-code',
        hue: 'blue',
        machine: 'studio-mini',
      };
    }
    if (item.sessionId === 'session-stopped-8') {
      return {
        ...base,
        reporterName: 'lost-bot',
        benchId: 'cloud-2',
        harness: 'codex',
        hue: 'violet',
        machine: null,
        lost: true,
      };
    }
    if (item.sessionId === 'session-options-2') {
      return {
        ...base,
        reporterName: 'cloud-1',
        benchId: 'cloud-1',
        harness: 'codex',
        hue: 'violet',
        machine: null,
      };
    }
    return null;
  }

  static named(name: string, props: { minutesAgo: number }): StubNeedsYouItem {
    if (name === 'orphan' || name === 'orphan-untitled') {
      return {
        id: `b0000000-0000-4000-8000-0000000000${name === 'orphan' ? '06' : '07'}`,
        kind: 'orphaned_objective',
        objective: {
          nodeId: name === 'orphan' ? 'PVT_gone' : 'PVT_lost',
          title: name === 'orphan' ? 'Old roadmap' : null,
        },
        openedAt: NeedsYouItems.minutesAgo(props.minutesAgo),
        resolvedAt: null,
      };
    }
    if (StubAskItems.isName(name)) {
      return StubAskItems.named(name, props);
    }
    if (name === 'deploy') return NeedsYouItems.deploy(props.minutesAgo);
    if (name === 'mention-calm' || name === 'mention-urgent') {
      return StubMentionItems.named({
        urgent: name === 'mention-urgent',
        minutesAgo: props.minutesAgo,
      });
    }
    if (name === 'jira-overdue' || name === 'jira-week') {
      const overdue = name === 'jira-overdue';
      return {
        id: `b0000000-0000-4000-8000-0000000000${overdue ? '09' : '10'}`,
        kind: 'jira_due_issue',
        issue: {
          key: overdue ? 'DL-10' : 'DL-11',
          summary: overdue
            ? 'Draft the synthetic report'
            : 'Review the synthetic plan',
          url: `https://example.atlassian.net/browse/${overdue ? 'DL-10' : 'DL-11'}`,
          dueDate: NeedsYouItems.daysFromToday(overdue ? -1 : 2),
        },
        openedAt: NeedsYouItems.minutesAgo(props.minutesAgo),
        resolvedAt: null,
      };
    }
    const item =
      name === 'stopped'
        ? NeedsYouItems.stoppedWithoutWhere(props.minutesAgo)
        : NeedsYouItems.withoutWhere(name, props.minutesAgo);
    const session = NeedsYouItems.sessionOf(item);
    return {
      ...item,
      where:
        session === null
          ? null
          : {
              harness: session.harness,
              machine: session.machine,
              benchId: session.benchId,
              reporterName: session.reporterName,
              hue: session.hue,
            },
    };
  }

  private static deploy(minutesAgo: number): StubMajorBreakNeedsYouItem {
    return {
      id: 'b0000000-0000-4000-8000-000000000011',
      kind: 'major_break',
      workflow: {
        repository: 'acme/lps-api',
        name: 'Deploy to staging',
        branch: 'main',
        runNumber: 41,
        runUrl: 'https://github.com/acme/lps-api/actions/runs/41',
      },
      openedAt: NeedsYouItems.minutesAgo(minutesAgo),
      resolvedAt: null,
    };
  }

  private static stoppedWithoutWhere(minutesAgo: number): StubItemWithoutWhere {
    return {
      reportedBy,
      kind: 'stopped_responding',
      openedAt: NeedsYouItems.minutesAgo(minutesAgo),
      resolvedAt: null,
      id: 'b0000000-0000-4000-8000-000000000008',
      sessionId: 'session-stopped-8',
      agentId: null,
      question: null,
    };
  }

  private static withoutWhere(
    name: string,
    minutesAgo: number,
  ): StubItemWithoutWhere {
    const base = {
      reportedBy,
      kind: 'needs_input' as const,
      openedAt: NeedsYouItems.minutesAgo(minutesAgo),
      resolvedAt: null,
    };
    switch (name) {
      case 'outbox':
        return {
          ...base,
          id: 'b0000000-0000-4000-8000-000000000001',
          sessionId: 'session-outbox-1',
          agentId: 'hooks-builder',
          question: { text: 'Which outbox path should be the default?' },
        };
      case 'options':
        return {
          ...base,
          id: 'b0000000-0000-4000-8000-000000000002',
          sessionId: 'session-options-2',
          agentId: 'release-bot',
          question: structuredClone(optionsQuestion),
        };
      case 'markup':
        return {
          ...base,
          id: 'b0000000-0000-4000-8000-000000000003',
          sessionId: 'session-markup-3',
          agentId: null,
          question: { text: '<img src=x onerror=alert(1)> Run the migration?' },
        };
      case 'silent':
        return {
          ...base,
          id: 'b0000000-0000-4000-8000-000000000004',
          sessionId: 'session-silent-4',
          agentId: 'nightly-triage',
          question: null,
        };
      case 'review':
        return {
          ...base,
          id: 'b0000000-0000-4000-8000-000000000005',
          sessionId: 'session-review-5',
          agentId: 'review-bot',
          question: { text: 'Should the relay start before #141 merges?' },
        };
      default:
        throw new Error(`No Needs you item is named ${name}`);
    }
  }

  private static daysFromToday(days: number): string {
    const day = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    return day.toISOString().slice(0, 10);
  }

  private static minutesAgo(minutes: number): string {
    return new Date(Date.now() - minutes * 60_000).toISOString();
  }
}
