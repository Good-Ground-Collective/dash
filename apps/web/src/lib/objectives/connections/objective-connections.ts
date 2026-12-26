import type {
  EpicObjective,
  InitiativeObjective,
  Objectives,
} from '#lib/api/objectives-contracts.ts';

/** What Mission Control says about the tracker connection an objective was read from. */
export class ObjectiveConnections {
  /** The connection the objective was read from, `null` when the list doesn’t name it. */
  static of(props: {
    connections: Objectives['connections'];
    objective: InitiativeObjective | EpicObjective;
  }): Objectives['connections'][number] | null {
    return (
      props.connections.find(({ id }) => id === props.objective.connectionId) ??
      null
    );
  }

  /** Whether the last read of the objective’s connection hit a cap. */
  static truncatedRead(props: {
    connections: Objectives['connections'];
    objective: InitiativeObjective | EpicObjective;
  }): boolean {
    return ObjectiveConnections.of(props)?.truncated === true;
  }
}
