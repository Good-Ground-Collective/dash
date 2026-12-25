import type { ObjectiveMissionReport } from '#lib/api/objective-missions/objective-mission-contracts.ts';

/** Sample missions as a flight-rules that reports `plannedWave` sends them. */
export class PlannedWaveMissions {
  /** `report` with each listed ticket's planned wave; a ticket left out carries none. */
  static of(props: {
    report: ObjectiveMissionReport;
    plannedWaves: Record<string, number>;
  }): ObjectiveMissionReport {
    const { report, plannedWaves } = props;
    const planned = (items: ObjectiveMissionReport['status']['done']) =>
      items.map((item) => {
        const plannedWave = plannedWaves[item.ticket.id];
        return plannedWave === undefined ? item : { ...item, plannedWave };
      });
    const { status } = report;

    return {
      ...report,
      status: {
        ...status,
        startable: planned(status.startable),
        inFlight: planned(status.inFlight),
        mergeable: planned(status.mergeable),
        awaitingHuman: planned(status.awaitingHuman),
        blocked: planned(status.blocked),
        done: planned(status.done),
      },
    };
  }
}
