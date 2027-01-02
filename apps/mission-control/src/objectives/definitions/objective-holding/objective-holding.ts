import type { HeldObjective } from '#src/objectives/contracts/held-objective.ts';
import type {
  ConnectionObjectives,
  ConnectionPlacements,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

/**
 * Which connection an objective is taken from when a workspace has several. An initiative wins
 * over an epic, and an objective is taken from the first connection that holds it in the order
 * `ObjectiveRecordReader.recordsFor` gives them in: those whose last read worked, then by
 * account. `DistinctObjectives` has by then left each initiative in only the connection whose
 * copy wins.
 */
export class ObjectiveHolding {
  /** The initiative or epic with tracker node id `id`, or null when no connection holds it. */
  static of(
    connections: readonly ConnectionObjectives[],
    id: string,
  ): HeldObjective | null {
    const chosen = ObjectiveHolding.recordOf(connections, id);
    if (chosen === null) {
      return null;
    }

    const { connection, level, record } = chosen;
    const { placements, tickets, sandboxMarks } = connection.records;
    const epicIds = new Set(
      level === 'epic'
        ? [id]
        : placements
            .filter(({ initiativeNodeId }) => initiativeNodeId === id)
            .map(({ epicNodeId }) => epicNodeId),
    );
    const markOf = (nodeId: string) =>
      sandboxMarks.find((mark) => mark.nodeId === nodeId)?.sandbox ?? null;
    const epics =
      level === 'epic'
        ? []
        : connection.records.epics.filter(({ nodeId }) => epicIds.has(nodeId));
    return {
      id,
      connectionId: connection.connectionId,
      provider: connection.provider,
      site: connection.site,
      level,
      title: record.title,
      url: record.url,
      sandbox: markOf(id),
      epics: epics.map(({ nodeId, title, url, state }) => ({
        nodeId,
        title,
        url,
        state,
        sandbox: markOf(nodeId),
      })),
      tickets: tickets.filter(({ epicNodeId }) => epicIds.has(epicNodeId)),
      connectionTickets: tickets,
    };
  }

  /** The record the objective is read from, with its level and the connection that holds it. */
  static recordOf<Connection extends Pick<ConnectionPlacements, 'records'>>(
    connections: readonly Connection[],
    id: string,
  ) {
    return (
      ObjectiveHolding.atLevel(connections, id, 'initiative') ??
      ObjectiveHolding.atLevel(connections, id, 'epic')
    );
  }

  private static atLevel<
    Connection extends Pick<ConnectionPlacements, 'records'>,
  >(
    connections: readonly Connection[],
    id: string,
    level: 'initiative' | 'epic',
  ) {
    for (const connection of connections) {
      const record = connection.records[`${level}s`].find(
        ({ nodeId }) => nodeId === id,
      );
      if (record !== undefined) {
        return { connection, level, record };
      }
    }
    return null;
  }
}
