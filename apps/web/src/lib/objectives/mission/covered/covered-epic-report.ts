import { missionBuckets } from '@good-ground-collective/agentic-communication-standards';
import type {
  MissionStatusReport,
  ObjectiveMissionReport,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { InitiativeObjective } from '#lib/api/objectives-contracts.ts';
import { MissionEpicOrder } from '#lib/objectives/mission/mission-epic-order.ts';

/** An initiative’s mission report cut down to one of its epics. */
export class CoveredEpicReport {
  /**
   * The report itself, or for one covering `epic`, with only the epic’s items in its buckets,
   * counts to match, and the next actions that have an item left. What describes the run as a
   * whole stays.
   */
  static of(props: {
    report: ObjectiveMissionReport;
    initiative: InitiativeObjective | null;
    epic: { id: string; url: string } | null;
  }): ObjectiveMissionReport {
    const { report, initiative, epic } = props;
    if (epic === null || report.coveredBy === null) return report;
    const { status } = report;
    const members = MissionEpicOrder.itemsOf({
      initiative,
      epic,
      items: missionBuckets.flatMap((bucket) =>
        status[bucket].map((item) => ({ bucket, item })),
      ),
      repository: report.repository,
    });

    const narrowed: MissionStatusReport = {
      ...status,
      counts: { ...status.counts },
    };
    for (const bucket of missionBuckets) {
      narrowed[bucket] = members
        .filter((member) => member.bucket === bucket)
        .map(({ item }) => item);
      narrowed.counts[bucket] = narrowed[bucket].length;
    }
    narrowed.next = status.next.filter((action) =>
      members.some(({ item }) => item.action === action),
    );
    return { ...report, status: narrowed };
  }
}
