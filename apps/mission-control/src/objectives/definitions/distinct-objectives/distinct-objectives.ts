import type {
  ActivityRecord,
  PlacementRecord,
  TicketRecord,
} from '#src/objectives/contracts/objective-records.ts';

/** What deduplication looks at in one connection's records. */
interface HeldByConnection {
  provider: string;
  /** The Jira site the connection reads, or null for a tracker with no site. */
  site: string | null;
  records: {
    initiatives: readonly { nodeId: string }[];
    epics: readonly { nodeId: string }[];
    placements: readonly PlacementRecord[];
    tickets?: readonly TicketRecord[];
    activity?: readonly ActivityRecord[];
  };
}

/** The objectives of one tracker already taken by a connection. */
interface Taken {
  initiatives: Set<string>;
  placedEpics: Set<string>;
  standaloneEpics: Set<string>;
}

/**
 * Each initiative and epic once, when several connections hold the same one, such as two people's
 * tokens for one Jira site. Objectives are the same only within one tracker, a provider and its
 * Jira site, because Jira's issue ids repeat from site to site.
 */
export class DistinctObjectives {
  /**
   * `connections` in the order their copies win. An initiative an earlier connection holds is
   * dropped with its placements. An epic placed in an initiative its connection keeps stays, since
   * an epic can sit in several. An epic left with no such placement is dropped when any connection
   * keeps it placed, or an earlier one keeps it standalone; otherwise it stays, standalone. A
   * dropped epic takes its tickets' activity with it, so nothing counts it twice. Its tickets stay,
   * because dependency cycles run over all of a connection's tickets. Every connection is
   * answered, even one left with no objective.
   */
  static of<Connection extends HeldByConnection>(
    connections: readonly Connection[],
  ): Connection[] {
    const trackers = new Map<string, Taken>();
    const kept = connections.map((connection) => {
      const taken = DistinctObjectives.takenBy(trackers, connection);
      return {
        connection,
        taken,
        ...DistinctObjectives.kept(connection, taken),
      };
    });

    return kept.map(({ connection, taken, initiatives, placements }) => {
      const placed = new Set(placements.map(({ epicNodeId }) => epicNodeId));
      const dropped = new Set<string>();
      const epics = connection.records.epics.filter(({ nodeId }) => {
        if (placed.has(nodeId)) {
          return true;
        }
        if (
          taken.placedEpics.has(nodeId) ||
          taken.standaloneEpics.has(nodeId)
        ) {
          dropped.add(nodeId);
          return false;
        }
        taken.standaloneEpics.add(nodeId);
        return true;
      });

      // SAFETY: filtering only removes entries, so every list keeps its element type.
      return {
        ...connection,
        records: {
          ...connection.records,
          initiatives,
          epics,
          placements: connection.records.placements.filter(
            (placement) =>
              !dropped.has(placement.epicNodeId) &&
              !DistinctObjectives.lost(connection, initiatives, placement),
          ),
          ...DistinctObjectives.activityWithout(connection, dropped),
        },
      } as Connection;
    });
  }

  private static takenBy(
    trackers: Map<string, Taken>,
    connection: HeldByConnection,
  ): Taken {
    const tracker = JSON.stringify([connection.provider, connection.site]);
    const taken = trackers.get(tracker) ?? {
      initiatives: new Set<string>(),
      placedEpics: new Set<string>(),
      standaloneEpics: new Set<string>(),
    };
    trackers.set(tracker, taken);
    return taken;
  }

  /** The initiatives the connection keeps, and the placements in them, noting both as taken. */
  private static kept(connection: HeldByConnection, taken: Taken) {
    const initiatives = connection.records.initiatives.filter(
      ({ nodeId }) => !taken.initiatives.has(nodeId),
    );
    const ids = new Set(initiatives.map(({ nodeId }) => nodeId));
    const placements = connection.records.placements.filter(
      ({ initiativeNodeId }) => ids.has(initiativeNodeId),
    );

    for (const id of ids) {
      taken.initiatives.add(id);
    }
    for (const { epicNodeId } of placements) {
      taken.placedEpics.add(epicNodeId);
    }
    return { initiatives, placements };
  }

  /** Whether the placement's initiative is one the connection held and had dropped. */
  private static lost(
    connection: HeldByConnection,
    initiatives: readonly { nodeId: string }[],
    placement: PlacementRecord,
  ): boolean {
    const isIt = ({ nodeId }: { nodeId: string }) =>
      nodeId === placement.initiativeNodeId;
    return connection.records.initiatives.some(isIt) && !initiatives.some(isIt);
  }

  private static activityWithout(
    connection: HeldByConnection,
    epics: ReadonlySet<string>,
  ) {
    const { tickets = [], activity } = connection.records;
    if (activity === undefined) {
      return {};
    }
    const dropped = new Set(
      tickets
        .filter(({ epicNodeId }) => epics.has(epicNodeId))
        .map(({ nodeId }) => nodeId),
    );
    return {
      activity: activity.filter(
        ({ ticketNodeId }) => !dropped.has(ticketNodeId),
      ),
    };
  }
}
