import type {
  AgentNeedsYouItem,
  ArtifactToLookAtNeedsYouItem,
  JiraDueNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';
import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';
import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';

const dayMilliseconds = 24 * 60 * 60 * 1000;
const weekdayFormat = new Intl.DateTimeFormat('en', {
  weekday: 'short',
  timeZone: 'UTC',
});
const dateFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/** The words a Needs you row shows for an item. */
export class NeedsYouWording {
  static pill(item: NeedsYouItem): string {
    if (item.kind === 'orphaned_objective') return 'Objective';
    if (item.kind === 'jira_due_issue') return 'Jira';
    if (item.kind === 'major_break') return 'Major break';
    if (item.kind === 'mention') return 'Mention';
    if (item.kind === 'artifact_to_look_at') return 'To look at';
    if (item.kind === 'stopped_responding') return 'Stopped responding';
    return item.question === null ? 'Needs input' : 'Question';
  }

  /** The line of the agent's question that asks, what happened to a session that stopped responding, or the title of an artifact to look at. */
  static headline(item: NeedsYouItem): string {
    if (item.kind === 'orphaned_objective') {
      return `No longer in your trackers: ${item.objective.title ?? 'an objective'}`;
    }
    if (item.kind === 'jira_due_issue') {
      return `${item.issue.key} ${item.issue.summary}`;
    }
    if (item.kind === 'major_break') {
      return `${item.workflow.name} is failing in ${item.workflow.repository}`;
    }
    if (item.kind === 'mention') {
      return `Mentioned by ${item.mention.author}`;
    }
    if (item.kind === 'artifact_to_look_at') return item.title;
    if (item.kind === 'stopped_responding') {
      return 'An agent stopped responding';
    }
    return item.question === null
      ? 'An agent is waiting for you'
      : QuestionMarkdown.summary(item.question.text);
  }

  /** The subagent that asked, the session itself, or the agent that made an artifact to look at. */
  static agent(item: AgentNeedsYouItem | ArtifactToLookAtNeedsYouItem): string {
    if (item.kind === 'artifact_to_look_at') return item.agentName;
    return item.agentId ?? 'Main session';
  }

  /** “claude-code on studio-mini”: the harness and the machine, else the bench, else the name it reports as. `null` until the item's session is known. */
  static where(item: NeedsYouItem): string | null {
    if (!NeedsYouItemKinds.agent(item) || item.where === null) return null;
    const { harness, machine, benchId, reporterName } = item.where;
    return `${harness} on ${machine ?? benchId ?? reporterName}`;
  }

  /** Where the agent runs, until its session is known. */
  static place(where: string | null): string {
    return where ?? 'Unknown bench';
  }

  /** When a Jira issue is due, against the viewer's own calendar day: “Overdue”, “Due today”, “Due Thu” for the rest of the week and “Due Dec 12” beyond it. */
  static due(props: { item: JiraDueNeedsYouItem; now: Date }): string {
    const [year = 0, month = 1, day = 1] = props.item.issue.dueDate
      .split('-')
      .map(Number);
    const due = Date.UTC(year, month - 1, day);
    const today = Date.UTC(
      props.now.getFullYear(),
      props.now.getMonth(),
      props.now.getDate(),
    );
    const days = Math.round((due - today) / dayMilliseconds);

    if (days < 0) return 'Overdue';
    if (days === 0) return 'Due today';
    if (days < 7) return `Due ${weekdayFormat.format(due)}`;
    return `Due ${dateFormat.format(due)}`;
  }
}
