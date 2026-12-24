import type { HeldObjective } from '#src/objectives/contracts/held-objective.ts';
import type { ConnectionObjectives } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

/**
 * Which connection an objective is taken from when a person has several. An initiative wins over
 * an epic, and an objective several connections hold is taken from the first by account, which is
 * the order `ObjectiveRecordReader.recordsFor` gives them in.
 */
export class ObjectiveHolding {
  /** The initiative or epic with tracker node id `id`, or null when no connection holds it. */
  static of(
    connections: readonly ConnectionObjectives[],
    id: string,
  ): HeldObjective | null {
    return (
      ObjectiveHolding.initiative(connections, id) ??
      ObjectiveHolding.epic(connections, id)
    );
  }

  private static initiative(
    connections: readonly ConnectionObjectives[],
    id: string,
  ): HeldObjective | null {
    for (const { connectionId, provider, records } of connections) {
      const initiative = records.initiatives.find(
        ({ nodeId }) => nodeId === id,
      );
      if (initiative !== undefined) {
        const epicIds = new Set(
          records.placements
            .filter(({ initiativeNodeId }) => initiativeNodeId === id)
            .map(({ epicNodeId }) => epicNodeId),
        );
        return {
          id,
          connectionId,
          provider,
          level: 'initiative',
          url: initiative.url,
          tickets: records.tickets.filter(({ epicNodeId }) =>
            epicIds.has(epicNodeId),
          ),
          connectionTickets: records.tickets,
        };
      }
    }
    return null;
  }

  private static epic(
    connections: readonly ConnectionObjectives[],
    id: string,
  ): HeldObjective | null {
    for (const { connectionId, provider, records } of connections) {
      const epic = records.epics.find(({ nodeId }) => nodeId === id);
      if (epic !== undefined) {
        return {
          id,
          connectionId,
          provider,
          level: 'epic',
          url: epic.url,
          tickets: records.tickets.filter(
            ({ epicNodeId }) => epicNodeId === id,
          ),
          connectionTickets: records.tickets,
        };
      }
    }
    return null;
  }
}
