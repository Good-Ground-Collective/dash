import type { ConnectionObjectives } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

/** The tickets under an initiative or epic, read from the rows the last reconcile stored. */
export class ObjectiveTickets {
  /** The URL of every epic and every ticket under the initiative or epic `id`, with no cap, or `null` when `id` is in none of `connections`. An initiative's epics are the ones placed in it, and an epic that sits in several initiatives is listed under each. */
  static urlsUnder(props: {
    connections: readonly ConnectionObjectives[];
    id: string;
  }): string[] | null {
    for (const { records } of props.connections) {
      const isInitiative = records.initiatives.some(
        ({ nodeId }) => nodeId === props.id,
      );
      const epicIds = isInitiative
        ? records.placements
            .filter(({ initiativeNodeId }) => initiativeNodeId === props.id)
            .map(({ epicNodeId }) => epicNodeId)
        : [props.id];
      const epics = records.epics.filter(({ nodeId }) =>
        epicIds.includes(nodeId),
      );
      if (!isInitiative && epics.length === 0) {
        continue;
      }

      return [
        ...epics.map(({ url }) => url),
        ...records.tickets
          .filter(({ epicNodeId }) => epicIds.includes(epicNodeId))
          .map(({ url }) => url),
      ];
    }
    return null;
  }
}
