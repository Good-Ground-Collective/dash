import { z } from 'zod';
import type { ObjectiveMissionReport } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type {
  EpicObjective,
  InitiativeObjective,
  Objectives,
} from '#lib/api/objectives-contracts.ts';
import { MissionEpicMatch } from '#lib/objectives/mission/mission-epic-match.ts';
import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
import { ObjectiveOverviewMission } from '#lib/objectives/overview/objective-overview-mission.ts';
import type {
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
  readonly incomplete: OverviewIncompleteEpic[];
  /** The running mission's current epic and wave. */
  readonly current: string | null;

  constructor(props: ObjectiveOverviewProps) {
    const { objective, mission, truncated } =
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
      initiative === null ? ObjectiveOverview.ticketList(objective) : null;
    this.incomplete = listed.flatMap((epic) =>
      ObjectiveOverview.incompleteOf(epic, truncated),
    );
  }

  /** Whether the last read of the objective’s connection hit a cap. */
  static truncatedRead(props: {
    connections: Objectives['connections'];
    objective: Objective;
  }): boolean {
    return props.connections.some(
      ({ id, truncated }) =>
        id === props.objective.connectionId && truncated === true,
    );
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
      const state: OverviewEpicState =
        counts.total === 0
          ? 'empty'
          : counts.done === counts.total
            ? 'done'
            : epic.id === nowId
              ? 'now'
              : epic.id === next?.epic.id
                ? 'next'
                : 'later';
      return {
        ...ObjectiveOverview.ticketList(epic),
        id: epic.id,
        title: epic.title,
        ref: ObjectiveOverview.refOf(epic),
        progress: ObjectiveDetail.progressOf(epic),
        count: ObjectiveOverviewWording.count(counts.done, counts.total),
        state,
        stateLabel: ObjectiveOverviewWording.stateLabel(state),
        tone: ObjectiveOverviewWording.stateTone(state),
      };
    });
  }

  private static countsOf(epic: TicketedObjective): EpicCounts {
    const { progress, tasks } = epic;
    if (progress.source === 'tracker') {
      return { done: progress.done, total: progress.total };
    }
    const done = tasks.items.filter(
      ({ stage }) => stage === 'done' || stage === 'wont_do',
    ).length;
    return { done, total: tasks.total };
  }

  private static refOf(epic: TicketedObjective): string {
    const key = MissionEpicMatch.trailingKey(epic.url);
    return epic.provider === 'github' ? `#${key}` : key;
  }

  private static ticketList(epic: TicketedObjective): OverviewTicketList {
    const { items, total } = epic.tasks;
    return {
      tickets: items.map((task) => ({
        id: task.id,
        title: task.title,
        href: task.url,
        status: task.statusName,
        tone: ObjectiveOverviewWording.stageTone(task.stage),
      })),
      moreCount: Math.max(total - items.length, 0),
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

    const notice = ObjectiveOverviewWording.incomplete({
      epicTitle: epic.title,
      read,
    });
    return [{ id: epic.id, notice }];
  }
}
