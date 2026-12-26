import { z } from 'zod';
import type { ObjectiveAttentionReport } from '#lib/api/objective-attention/objective-attention-contracts.ts';
import type { ObjectiveMissionReport } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type {
  EpicObjective,
  InitiativeObjective,
} from '#lib/api/objectives-contracts.ts';
import { MissionEpicMatch } from '#lib/objectives/mission/mission-epic-match.ts';
import { AttentionRows } from '#lib/objectives/overview/attention-rows.ts';
import {
  ObjectiveDetail,
  type ObjectiveDetailProgress,
} from '#lib/objectives/objective-detail.ts';
import { ObjectiveOverviewMission } from '#lib/objectives/overview/objective-overview-mission.ts';
import type {
  OverviewAttentionRow,
  OverviewEpicRow,
  OverviewEpicState,
  OverviewIncompleteEpic,
  OverviewTicketList,
} from '#lib/objectives/overview/objective-overview-types.ts';
import { ObjectiveOverviewWording } from '#lib/objectives/overview/objective-overview-wording.ts';

type Objective = InitiativeObjective | EpicObjective;

/** An epic, or an epic listed alone because it sits in no initiative. */
type TicketedObjective = Pick<
  EpicObjective,
  'id' | 'title' | 'url' | 'provider' | 'progress' | 'tasks'
>;

interface EpicCounts {
  done: number;
  total: number;
}

/**
 * The most tickets Mission Control reads of one GitHub epic; mirrors `maxTicketsPerEpic` in
 * `integrations/github`.
 */
const githubTicketsPerEpic = 50;

export const objectiveOverviewPropsSchema = z.object({
  objective: z.custom<Objective>(),
  mission: z.custom<ObjectiveMissionReport>().nullable().default(null),
  attention: z
    .custom<ObjectiveAttentionReport>()
    .nullable()
    .default(null)
    .describe('`null` when the read failed.'),
  truncated: z
    .boolean()
    .default(false)
    .describe(
      'Whether the last read of the objective’s connection hit a cap, so lists are partial.',
    ),
});

export type ObjectiveOverviewProps = z.input<
  typeof objectiveOverviewPropsSchema
>;

/** An objective as its Overview tab shows it: an initiative's epics, or an epic's own tickets. */
export class ObjectiveOverview {
  /** An initiative's epics in its own order; `null` on an epic's own page. */
  readonly epics: OverviewEpicRow[] | null;
  /** An epic's own tickets; `null` on an initiative's page. */
  readonly tickets: OverviewTicketList | null;
  /** The stuck tickets, in the order Mission Control ranks them. */
  readonly attention: OverviewAttentionRow[];
  /** As the attention read says, or judged from the capped read when that one failed. */
  readonly incomplete: OverviewIncompleteEpic[];
  /** The running mission's current epic and wave. */
  readonly current: string | null;

  constructor(props: ObjectiveOverviewProps) {
    const { objective, mission, attention, truncated } =
      objectiveOverviewPropsSchema.parse(props);
    const initiative =
      'epics' in objective && !objective.standalone ? objective : null;
    const running = new ObjectiveOverviewMission({
      report: mission,
      initiative,
    });
    const listed: TicketedObjective[] =
      initiative === null ? [objective] : initiative.epics;

    this.current = running.current;
    this.epics =
      initiative === null
        ? null
        : ObjectiveOverview.rows(initiative.epics, running.epicId);
    this.tickets =
      initiative === null
        ? ObjectiveOverview.ticketList(objective, null)
        : null;
    this.attention = AttentionRows.of(attention?.items ?? []);
    this.incomplete =
      attention === null
        ? listed.flatMap((epic) =>
            ObjectiveOverview.incompleteOf(epic, truncated),
          )
        : attention.incomplete.map(ObjectiveOverview.noticeOf);
  }

  /** Next is the first unfinished epic after the one in flight, or the first of all with none. */
  private static rows(
    epics: EpicObjective[],
    nowId: string | null,
  ): OverviewEpicRow[] {
    const counted = epics.map((epic) => ({
      epic,
      counts: ObjectiveOverview.countsOf(epic),
    }));
    const nowIndex = epics.findIndex(({ id }) => id === nowId);
    const next = counted
      .slice(nowIndex + 1)
      .find(({ counts }) => counts.done < counts.total);

    return counted.map(({ epic, counts }) => {
      const state = ObjectiveOverview.stateOf({
        counts,
        ticketCount: epic.tasks.total,
        epicId: epic.id,
        nowId,
        nextId: next?.epic.id ?? null,
      });
      return {
        ...ObjectiveOverview.ticketList(epic, epic.title),
        id: epic.id,
        title: epic.title,
        ref: ObjectiveOverview.refOf(epic),
        progress: ObjectiveOverview.barOf(epic),
        count: ObjectiveOverviewWording.count(counts.done, counts.total),
        state,
        stateLabel: ObjectiveOverviewWording.stateLabel(state),
        tone: ObjectiveOverviewWording.stateTone(state),
      };
    });
  }

  /**
   * Whether an epic is broken down depends on the tickets it holds, counted or not: one whose
   * tickets are all Won’t do has nothing left to do, so it is done.
   */
  private static stateOf(props: {
    counts: EpicCounts;
    ticketCount: number;
    epicId: string;
    nowId: string | null;
    nextId: string | null;
  }): OverviewEpicState {
    const { counts, ticketCount, epicId, nowId, nextId } = props;
    if (ticketCount === 0) return 'empty';
    if (counts.done === counts.total) return 'done';
    if (epicId === nowId) return 'now';
    if (epicId === nextId) return 'next';
    return 'later';
  }

  /**
   * Won’t do tickets count towards neither side. An epic has no tracker progress only when none
   * of its tickets counts, and a hand-set percent never stands in for them.
   */
  private static countsOf(epic: TicketedObjective): EpicCounts {
    const { progress } = epic;
    if (progress.source !== 'tracker') return { done: 0, total: 0 };
    return { done: progress.done, total: progress.total };
  }

  /** The row’s bar, drawn from the same tickets as its count: none without tracker progress. */
  private static barOf(epic: EpicObjective): ObjectiveDetailProgress | null {
    if (epic.progress.source !== 'tracker') return null;
    return ObjectiveDetail.progressOf(epic);
  }

  private static refOf(epic: TicketedObjective): string {
    const key = MissionEpicMatch.trailingKey(epic.url);
    return epic.provider === 'github' ? `#${key}` : key;
  }

  /** `epicTitle` names the list where several epics are on screen, `null` where one is. */
  private static ticketList(
    epic: TicketedObjective,
    epicTitle: string | null,
  ): OverviewTicketList {
    const { items, total } = epic.tasks;
    const moreCount = Math.max(total - items.length, 0);
    return {
      tickets: items.map((task) => ({
        id: task.id,
        title: task.title,
        href: task.url,
        status: task.statusName,
        tone: ObjectiveOverviewWording.stageTone(task.stage),
      })),
      moreCount,
      moreName: ObjectiveOverviewWording.moreName({ moreCount, epicTitle }),
      moreHref: epic.url,
    };
  }

  /**
   * A capped read may have cut an epic’s tickets: on GitHub only an epic that filled the
   * per-epic cap can have been.
   */
  private static incompleteOf(
    epic: TicketedObjective,
    truncated: boolean,
  ): OverviewIncompleteEpic[] {
    const read = epic.tasks.total;
    const uncut =
      !truncated ||
      read === 0 ||
      (epic.provider === 'github' && read < githubTicketsPerEpic);
    if (uncut) return [];

    return [
      ObjectiveOverview.noticeOf({
        epicId: epic.id,
        epicTitle: epic.title,
        read,
      }),
    ];
  }

  private static noticeOf(epic: {
    epicId: string;
    epicTitle: string;
    read: number;
  }): OverviewIncompleteEpic {
    return {
      id: epic.epicId,
      notice: ObjectiveOverviewWording.incomplete(epic),
    };
  }
}
