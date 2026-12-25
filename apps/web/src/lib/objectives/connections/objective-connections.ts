import type {
  EpicObjective,
  InitiativeObjective,
  Objectives,
} from '#lib/api/objectives-contracts.ts';

/** What Mission Control says about the tracker connection an objective was read from. */
export class ObjectiveConnections {
  /** Whether the last read of the objective’s connection hit a cap. */
  static truncatedRead(props: {
    connections: Objectives['connections'];
    objective: InitiativeObjective | EpicObjective;
  }): boolean {
    return props.connections.some(
      ({ id, truncated }) =>
        id === props.objective.connectionId && truncated === true,
    );
  }
}
