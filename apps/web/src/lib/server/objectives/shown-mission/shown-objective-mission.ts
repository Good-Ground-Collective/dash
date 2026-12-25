import type { ObjectiveMissionReport } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type {
  EpicObjective,
  InitiativeObjective,
} from '#lib/api/objectives-contracts.ts';

export interface ShownMission {
  /**
   * The latest mission over this epic or initiative, or over the initiative covering an epic.
   * `null` when neither ran, or the read failed.
   */
  mission: ObjectiveMissionReport | null;
  /** The initiative `mission.coveredBy` names, `null` when the mission is the objective’s own. */
  coveringInitiative: InitiativeObjective | null;
}

export class ShownObjectiveMission {
  /**
   * The mission when it ran over this very objective, or over the initiative covering this epic,
   * with that initiative. A standalone epic is shaped like an initiative and runs epic missions.
   */
  static on(props: {
    objective: InitiativeObjective | EpicObjective;
    initiatives: readonly InitiativeObjective[];
    mission: ObjectiveMissionReport | null;
  }): ShownMission {
    const { objective, initiatives, mission } = props;
    const cover = mission?.coveredBy?.id;
    const kind =
      'epics' in objective && !objective.standalone ? 'initiative' : 'epic';
    const own = cover !== undefined || mission?.status.scope.kind === kind;
    return {
      mission: own ? mission : null,
      coveringInitiative: initiatives.find(({ id }) => id === cover) ?? null,
    };
  }
}
