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
  /** Why the connection's last read failed, or null when it worked. */
  lastError: string | null;
  records: {
    initiatives: readonly { nodeId: string }[];
    epics: readonly { nodeId: string }[];
    placements: readonly PlacementRecord[];
    tickets?: readonly TicketRecord[];
    activity?: readonly ActivityRecord[];
  };
}

/** One connection's copy of an initiative. */
interface InitiativeCopy {
  /** The connection's place in the order. */
  position: number;
  failed: boolean;
  /** How many epics the connection both holds and places in the initiative. */
  placedEpics: number;
}

/** The epics of one tracker already taken by a connection. */
interface Taken {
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
   * `connections` in connection order. Of the copies of one initiative, one whose connection's
   * last read worked beats one whose read failed, then the one with the most placed epics its
   * connection holds, then the first. The other copies are dropped with their placements. An epic
   * placed in an initiative its connection keeps stays, since an epic can sit in several. An epic
   * left with no such placement is dropped when any connection keeps it placed, or an earlier one
   * keeps it standalone; otherwise it stays, standalone. So when two tokens each see epics the
   * other can't under one initiative, the losing copy's own epics are listed standalone. A
   * dropped epic takes its tickets' activity with it, so nothing counts it twice. Its tickets
   * stay, because dependency cycles run over all of a connection's tickets. Every connection is
   * answered, even one left with no objective.
   */
  static of<Connection extends HeldByConnection>(
    connections: readonly Connection[],
  ): Connection[] {
    const winners = DistinctObjectives.winningCopies(connections);
    const trackers = new Map<string, Taken>();
    const kept = connections.map((connection, position) => {
      const taken = DistinctObjectives.takenBy(trackers, connection);
      const initiatives = connection.records.initiatives.filter(
        ({ nodeId }) =>
          winners.get(DistinctObjectives.keyOf(connection, nodeId))
            ?.position === position,
      );
      const ids = new Set(initiatives.map(({ nodeId }) => nodeId));
      const placements = connection.records.placements.filter(
        ({ initiativeNodeId }) => ids.has(initiativeNodeId),
      );
      for (const { epicNodeId } of placements) {
        taken.placedEpics.add(epicNodeId);
      }
      return { connection, taken, initiatives, placements };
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

  /** The copy each initiative is read from, keyed by `keyOf`. */
  private static winningCopies(
    connections: readonly HeldByConnection[],
  ): ReadonlyMap<string, InitiativeCopy> {
    const winners = new Map<string, InitiativeCopy>();
    for (const [position, connection] of connections.entries()) {
      const epics = new Set(
        connection.records.epics.map(({ nodeId }) => nodeId),
      );
      for (const { nodeId } of connection.records.initiatives) {
        const key = DistinctObjectives.keyOf(connection, nodeId);
        const copy = {
          position,
          failed: connection.lastError !== null,
          placedEpics: connection.records.placements.filter(
            (placement) =>
              placement.initiativeNodeId === nodeId &&
              epics.has(placement.epicNodeId),
          ).length,
        };
        const winner = winners.get(key);
        if (winner === undefined || DistinctObjectives.beats(copy, winner)) {
          winners.set(key, copy);
        }
      }
    }
    return winners;
  }

  /** Whether `copy` wins over `earlier`, a copy from a connection before it in the order. */
  private static beats(copy: InitiativeCopy, earlier: InitiativeCopy): boolean {
    return copy.failed === earlier.failed
      ? copy.placedEpics > earlier.placedEpics
      : earlier.failed;
  }

  private static keyOf(
    connection: HeldByConnection,
    initiativeNodeId: string,
  ): string {
    return JSON.stringify([
      connection.provider,
      connection.site,
      initiativeNodeId,
    ]);
  }

  private static takenBy(
    trackers: Map<string, Taken>,
    connection: HeldByConnection,
  ): Taken {
    const tracker = JSON.stringify([connection.provider, connection.site]);
    const taken = trackers.get(tracker) ?? {
      placedEpics: new Set<string>(),
      standaloneEpics: new Set<string>(),
    };
    trackers.set(tracker, taken);
    return taken;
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
