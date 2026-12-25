import { z } from 'zod';
import type { InitiativeObjective } from '#lib/api/objectives-contracts.ts';
import type { ObjectiveMissionReport } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';
import { ObjectiveOverviewWording } from '#lib/objectives/overview/objective-overview-wording.ts';

export const objectiveOverviewMissionPropsSchema = z.object({
  report: z.custom<ObjectiveMissionReport>().nullable(),
  initiative: z
    .custom<InitiativeObjective>()
    .nullable()
    .describe('`null` on an epic’s own page.'),
});

export type ObjectiveOverviewMissionProps = z.input<
  typeof objectiveOverviewMissionPropsSchema
>;

/** Where a running mission stands, as the Overview names it. A complete mission runs no longer. */
export class ObjectiveOverviewMission {
  /** The objective id of the initiative's epic in flight, `null` when there is none. */
  readonly epicId: string | null;
  /** The current epic and wave, `null` when no mission runs or it names neither. */
  readonly current: string | null;

  constructor(props: ObjectiveOverviewMissionProps) {
    const { report, initiative } =
      objectiveOverviewMissionPropsSchema.parse(props);
    const mission =
      report === null || report.status.complete
        ? null
        : new ObjectiveMission({ report, initiative });
    const epic =
      mission?.epicOrder.find(({ state }) => state === 'now') ?? null;
    const waves = initiative === null ? (mission?.waves ?? []) : epic?.waves;
    const wave = waves?.find(({ standing }) => standing === 'now') ?? null;

    this.epicId = epic?.id ?? null;
    this.current = ObjectiveOverviewWording.current({
      epicTitle: epic?.title ?? null,
      wave: wave?.number ?? null,
    });
  }
}
