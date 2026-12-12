import { z } from 'zod';
import type { ObjectiveProfile } from '#lib/api/objective-detail/objective-detail-contracts.ts';
import type { ObjectiveActivity } from '#lib/api/objective-activity/objective-activity-contracts.ts';
import type {
  EpicObjective,
  EpicTask,
  InitiativeObjective,
  WorkItemStage,
} from '#lib/api/objectives-contracts.ts';
import {
  type ObjectiveArtifactRow,
  type ObjectiveArtifactsHeading,
  ObjectiveActivityRows,
  type ObjectiveWaitingRow,
} from '#lib/objectives/objective-activity-rows.ts';
import {
  type ObjectiveEngineerView,
  ObjectiveProfileView,
} from '#lib/objectives/profile/objective-profile-view.ts';
import {
  type ObjectiveField,
  ObjectiveRows,
} from '#lib/objectives/objective-rows.ts';
import { ObjectiveSources } from '#lib/objectives/sync/objective-sources.ts';

type Objective = InitiativeObjective | EpicObjective;

/** How many tickets a work group lists before the rest collapse behind “Show N more”. */
export const groupPreviewSize = 5;

export type WorkGroupKey = 'review' | 'doing' | 'todo' | 'done';

export type ProgressStage = 'done' | 'review' | 'doing' | 'open';

/** What the objective is, as its header names it. */
export interface ObjectiveSource {
  label: string;
  /** The tracker's own name: “GitHub” or “Jira”. */
  tracker: string;
  /** “Open on GitHub” or “Open in Jira”. */
  linkOut: string;
}

/** One stretch of the wide progress bar, as a share of the whole. */
export interface DetailProgressSegment {
  stage: ProgressStage;
  count: number;
  percent: number;
}

export interface ObjectiveDetailProgress {
  /** “7 of 18 done”, or “40%” when set by hand. */
  label: string;
  /** Done, review, doing, then open; stages with nothing in them are left out. */
  segments: DetailProgressSegment[];
  fromDash: boolean;
}

export interface WorkTicket {
  id: string;
  title: string;
  href: string;
  stateLabel: string;
  assignee: string | null;
}

export interface WorkGroup {
  key: WorkGroupKey;
  title: string;
  count: number;
  /** The first tickets, always listed. */
  visible: WorkTicket[];
  /** The tickets behind “Show N more”. */
  collapsed: WorkTicket[];
}

const groupTitles = {
  review: 'In review',
  doing: 'In progress',
  todo: 'To do',
  done: 'Done',
} satisfies Record<WorkGroupKey, string>;

const groupOfStage = {
  review: 'review',
  doing: 'doing',
  todo: 'todo',
  done: 'done',
  wont_do: 'done',
} satisfies Record<WorkItemStage, WorkGroupKey>;

const groupOrder: WorkGroupKey[] = ['review', 'doing', 'todo', 'done'];

const progressOrder: ProgressStage[] = ['done', 'review', 'doing', 'open'];

export const objectiveDetailPropsSchema = z.object({
  objective: z.custom<Objective>(),
  activity: z
    .custom<ObjectiveActivity>()
    .default({ artifacts: [], waiting: [] })
    .describe(
      'What the person’s agents published for the objective’s tickets and wait on them for.',
    ),
  profile: z
    .custom<ObjectiveProfile>()
    .nullable()
    .default(null)
    .describe(
      'The engineer and description Mission Control stored; omitted or `null` when the read failed or was not made, so the engineer and description are unread.',
    ),
});

export type ObjectiveDetailProps = z.input<typeof objectiveDetailPropsSchema>;

/** An initiative or epic as its own page shows it: header facts, progress across its tickets, its work by state, and its artifacts. */
export class ObjectiveDetail {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly priority: ObjectiveField | null;
  readonly due: ObjectiveField | null;
  readonly source: ObjectiveSource;
  readonly progress: ObjectiveDetailProgress | null;
  readonly groups: WorkGroup[];
  /** How many tickets Mission Control left out of the lists, which the tracker still holds. */
  readonly hiddenCount: number;
  readonly artifacts: ObjectiveArtifactRow[];
  readonly artifactsHeading: ObjectiveArtifactsHeading;
  /** The questions that wait on the person for this objective's tickets, newest first. */
  readonly waiting: ObjectiveWaitingRow[];
  /** False when Mission Control's detail read failed, so the engineer and description are unknown rather than empty. */
  readonly profileRead: boolean;
  /** `null` when the tracker names no engineer, or the profile was not read. */
  readonly engineer: ObjectiveEngineerView | null;
  /** Markdown, or `null` when the tracker has none or only blank text. */
  readonly description: string | null;

  constructor(props: ObjectiveDetailProps) {
    const { objective, activity, profile } =
      objectiveDetailPropsSchema.parse(props);
    const row = ObjectiveRows.of(objective);
    const lists = ObjectiveDetail.ticketLists(objective);

    this.id = row.id;
    this.title = row.title;
    this.href = row.href;
    this.priority = row.priority;
    this.due = row.due;
    this.source = ObjectiveDetail.sourceOf(objective);
    this.progress = ObjectiveDetail.progressOf(objective);
    this.groups = ObjectiveDetail.groupsOf(lists.flatMap(({ items }) => items));
    this.hiddenCount = lists.reduce(
      (hidden, { items, total }) => hidden + Math.max(total - items.length, 0),
      0,
    );
    this.artifacts = ObjectiveActivityRows.artifacts(activity);
    this.artifactsHeading = ObjectiveActivityRows.heading(activity);
    this.waiting = ObjectiveActivityRows.waiting(activity);
    this.profileRead = profile !== null;
    this.engineer =
      profile === null ? null : ObjectiveProfileView.engineer(profile);
    this.description =
      profile === null ? null : ObjectiveProfileView.description(profile);
  }

  /** The objective with this tracker node id: an initiative, else the first epic that has it, since an epic can sit under several initiatives. */
  static find(props: {
    initiatives: InitiativeObjective[];
    id: string;
  }): Objective | null {
    const { initiatives, id } = props;
    const initiative = initiatives.find((candidate) => candidate.id === id);
    if (initiative !== undefined) return initiative;

    for (const candidate of initiatives) {
      const epic = candidate.epics.find(({ id: epicId }) => epicId === id);
      if (epic !== undefined) return epic;
    }
    return null;
  }

  private static sourceOf(objective: Objective): ObjectiveSource {
    const tracker = ObjectiveSources.label(objective.provider);
    const linkOut = ObjectiveSources.linkOut(objective.provider);
    const nested = !('standalone' in objective);
    if (objective.provider === 'github') {
      const label = nested ? 'GitHub epic' : 'GitHub Project';
      return { label, tracker, linkOut };
    }
    if (objective.provider === 'jira') {
      const epic = nested || objective.standalone;
      return { label: epic ? 'Jira epic' : 'Jira idea', tracker, linkOut };
    }
    return { label: tracker, tracker, linkOut };
  }

  private static ticketLists(objective: Objective): EpicObjective['tasks'][] {
    if (!('epics' in objective)) return [objective.tasks];
    return [objective.tasks, ...objective.epics.map(({ tasks }) => tasks)];
  }

  /** An initiative counts its epics' tickets, not its closed epics; a hand-set percent stays as set. */
  private static progressOf(
    objective: Objective,
  ): ObjectiveDetailProgress | null {
    const { progress } = objective;
    if (progress.source === 'none') return null;
    if (progress.source === 'manual') {
      return {
        label: `${String(progress.percent)}%`,
        segments: [{ stage: 'done', count: 0, percent: progress.percent }],
        fromDash: true,
      };
    }

    const counts = ObjectiveDetail.ticketCounts(objective);
    if (counts.total === 0) return null;

    const stages = {
      done: counts.done,
      review: counts.review,
      doing: counts.doing,
      open: counts.total - counts.done - counts.review - counts.doing,
    } satisfies Record<ProgressStage, number>;
    return {
      label: `${String(counts.done)} of ${String(counts.total)} done`,
      segments: progressOrder
        .filter((stage) => stages[stage] > 0)
        .map((stage) => ({
          stage,
          count: stages[stage],
          percent: (stages[stage] / counts.total) * 100,
        })),
      fromDash: false,
    };
  }

  private static ticketCounts(objective: Objective): {
    done: number;
    review: number;
    doing: number;
    total: number;
  } {
    const sources =
      'epics' in objective && objective.epics.length > 0
        ? objective.epics.map(({ progress }) => progress)
        : [objective.progress];

    return sources.reduce(
      (sum, progress) =>
        progress.source === 'tracker'
          ? {
              done: sum.done + progress.done,
              review: sum.review + progress.review,
              doing: sum.doing + progress.doing,
              total: sum.total + progress.total,
            }
          : sum,
      { done: 0, review: 0, doing: 0, total: 0 },
    );
  }

  private static groupsOf(tasks: EpicTask[]): WorkGroup[] {
    return groupOrder.flatMap((key) => {
      const tickets = tasks
        .filter(({ stage }) => groupOfStage[stage] === key)
        .map((task) => ObjectiveDetail.ticketOf(task));
      if (tickets.length === 0) return [];

      return [
        {
          key,
          title: groupTitles[key],
          count: tickets.length,
          visible: tickets.slice(0, groupPreviewSize),
          collapsed: tickets.slice(groupPreviewSize),
        },
      ];
    });
  }

  private static ticketOf(task: EpicTask): WorkTicket {
    return {
      id: task.id,
      title: task.title,
      href: task.url,
      stateLabel: task.statusName,
      assignee: task.assignees.length === 0 ? null : task.assignees.join(', '),
    };
  }
}
