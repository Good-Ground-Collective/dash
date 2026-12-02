import type {
  EpicObjective,
  EpicTask,
  InitiativeObjective,
  ObjectiveHint,
  ObjectiveProgress,
  ObjectiveStatus,
  WorkItemStage,
} from '#lib/api/objectives-contracts.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';
import {
  type ProgressRingView,
  ProgressRings,
} from '#lib/objectives/progress/progress-rings.ts';
import { ObjectiveSources } from '#lib/objectives/sync/objective-sources.ts';

type Objective = InitiativeObjective | EpicObjective;
type Update = NonNullable<Objective['latestUpdate']>;

/** A value Dash shows, and whether it came from Dash rather than the tracker. */
export interface ObjectiveField {
  label: string;
  fromDash: boolean;
}

/** One stretch of a progress bar, as a share of its whole. */
export interface ProgressSegment {
  stage: Extract<WorkItemStage, 'done' | 'review' | 'doing'>;
  percent: number;
}

/** One count beside the bar: how many items are in a stage the reader tells apart. To do and doing are one “open” count. */
export interface ProgressCount {
  kind: 'done' | 'review' | 'open';
  count: number;
  /** The count alone, or with its stage written out when it is the only count shown: “2 in review”. */
  text: string;
}

export interface ObjectiveProgressView {
  /** “66 done, 12 in review, 1 open” (stages with nothing left out), or “40%” when set by hand. */
  label: string;
  /** The counts to show beside the bar, in done, review, open order; empty for a hand-set percent or an empty epic. */
  counts: ProgressCount[];
  /** The share that is done. */
  percent: number;
  /** Done, then review, then doing, each as a share of the whole bar. Stages with nothing in them are left out. */
  segments: ProgressSegment[];
  fromDash: boolean;
}

/** One of an epic's tasks as its list shows it. */
export interface ObjectiveTaskRow {
  id: string;
  title: string;
  href: string;
  done: boolean;
  stage: WorkItemStage;
  /** The tracker's own name for the task's status, such as “In Review”. */
  stateLabel: string;
  /** The people it is assigned to, or null when nobody has it. */
  assignee: string | null;
}

/** An epic's task list: open tasks first, and how many more the epic has on GitHub than are listed. */
export interface ObjectiveTaskList {
  items: ObjectiveTaskRow[];
  hiddenCount: number;
}

/** An initiative or epic as its row shows it. Every row links to the tracker. */
export interface ObjectiveRow {
  id: string;
  title: string;
  href: string;
  status: ObjectiveStatus;
  priority: ObjectiveField | null;
  /** “Due 12 Dec”, or with the year when it isn't this year. */
  due: ObjectiveField | null;
  progress: ObjectiveProgressView | null;
  /** The row's progress as its ring draws it: epics for an initiative, tickets for an epic. */
  ring: ProgressRingView;
  /** Whether the tracker counts any linked work under the row, even work that is done and so out of the list. */
  hasTrackedWork: boolean;
  update: { text: string; href: string } | null;
  next: { title: string; href: string } | null;
  tasks: ObjectiveTaskList;
  hints: string[];
  dueAfterInitiative: boolean;
  /** The tracker the row links out to, as link-out copy names it: “Open on GitHub”. */
  sourceLabel: string;
  /** Whether the tracker marks epics with an `epic` label the reader can add, as GitHub Projects do. */
  labelsEpics: boolean;
}

const hintLabels = {
  all_tickets_closed: null,
  all_epics_closed: null,
  no_recent_activity: 'No activity in 14 days',
} satisfies Record<ObjectiveHint, string | null>;

const stageWords = {
  done: (count: number) => `${String(count)} done`,
  review: (count: number) => `${String(count)} in review`,
  open: (count: number) => `${String(count)} open`,
} satisfies Record<ProgressCount['kind'], (count: number) => string>;

const updateVerbs = {
  ticket_closed: 'closed',
  pull_request_merged: 'merged a pull request for',
  commented: 'commented on',
} satisfies Record<Update['kind'], string>;

export class ObjectiveRows {
  static of(objective: Objective): ObjectiveRow {
    return {
      id: objective.id,
      title: objective.title,
      href: objective.url,
      status: objective.status,
      priority:
        objective.priority === null
          ? null
          : {
              label: objective.priority.value,
              fromDash: objective.priority.source === 'dash',
            },
      due:
        objective.dueDate === null
          ? null
          : {
              label: `Due ${ObjectiveRows.day(objective.dueDate.value)}`,
              fromDash: objective.dueDate.source === 'dash',
            },
      progress: ObjectiveRows.progress(objective.progress),
      ring: ProgressRings.of({
        progress: objective.progress,
        unit: 'epics' in objective ? 'epics' : 'tickets',
      }),
      hasTrackedWork:
        objective.progress.source === 'tracker' && objective.progress.total > 0,
      update: ObjectiveRows.update(objective.latestUpdate),
      next:
        objective.nextTicket === null
          ? null
          : {
              title: objective.nextTicket.title,
              href: objective.nextTicket.url,
            },
      tasks: ObjectiveRows.tasks(objective),
      hints: objective.hints.flatMap((hint) => {
        const label = hintLabels[hint];
        return label === null ? [] : [label];
      }),
      dueAfterInitiative:
        'dueAfterInitiative' in objective && objective.dueAfterInitiative,
      sourceLabel: ObjectiveSources.label(objective.provider),
      labelsEpics: ObjectiveSources.labelsEpics(objective.provider),
    };
  }

  static tasks(objective: Objective): ObjectiveTaskList {
    if (!('tasks' in objective)) return { items: [], hiddenCount: 0 };
    const { items, total } = objective.tasks;
    return {
      items: items.map((task) => ObjectiveRows.task(task)),
      hiddenCount: Math.max(total - items.length, 0),
    };
  }

  static progress(progress: ObjectiveProgress): ObjectiveProgressView | null {
    if (progress.source === 'none') return null;
    if (progress.source === 'manual') {
      return {
        label: `${progress.percent}%`,
        counts: [],
        percent: progress.percent,
        segments: [{ stage: 'done', percent: progress.percent }],
        fromDash: true,
      };
    }
    if (progress.total === 0) return null;

    const share = (count: number) => (count / progress.total) * 100;
    const segments: ProgressSegment[] = [
      { stage: 'done', percent: share(progress.done) },
      { stage: 'review', percent: share(progress.review) },
      { stage: 'doing', percent: share(progress.doing) },
    ];

    const byStage: Omit<ProgressCount, 'text'>[] = [
      { kind: 'done', count: progress.done },
      { kind: 'review', count: progress.review },
      { kind: 'open', count: progress.total - progress.done - progress.review },
    ];
    const counts = byStage.filter(({ count }) => count > 0);

    return {
      label: counts
        .map(({ kind, count }) => stageWords[kind](count))
        .join(', '),
      counts: counts.map((entry) => ({
        ...entry,
        text:
          counts.length === 1
            ? stageWords[entry.kind](entry.count)
            : String(entry.count),
      })),
      percent: Math.round(share(progress.done)),
      segments: segments.filter(({ percent }) => percent > 0),
      fromDash: false,
    };
  }

  /** “grace closed “Fix login” · 2 hours ago”. */
  static update(update: Update | null): ObjectiveRow['update'] {
    if (update === null) return null;
    const who = update.actor ?? 'Someone';
    const when = RelativeTime.since(update.occurredAt);
    return {
      text: `${who} ${updateVerbs[update.kind]} “${update.ticket.title}” · ${when}`,
      href: update.url,
    };
  }

  /** A calendar date as “12 Dec”, adding the year when it isn't the current one. */
  static day(isoDate: string): string {
    const date = new Date(`${isoDate}T00:00:00Z`);
    const sameYear = date.getUTCFullYear() === new Date().getUTCFullYear();
    const options: Intl.DateTimeFormatOptions = {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    };
    if (!sameYear) options.year = 'numeric';
    return new Intl.DateTimeFormat('en-GB', options).format(date);
  }

  private static task(task: EpicTask): ObjectiveTaskRow {
    return {
      id: task.id,
      title: task.title,
      href: task.url,
      done: task.stage === 'done' || task.stage === 'wont_do',
      stage: task.stage,
      stateLabel: task.statusName,
      assignee: task.assignees.length === 0 ? null : task.assignees.join(', '),
    };
  }
}
