import {
  type MissionScopeKeyValue,
  MissionScopeKey,
} from '@good-ground-collective/agentic-communication-standards';

import type { ConnectionPlacements } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

/** What the workspace's tracker says about one mission: whether it is closed, and the other scopes it is placed with. */
export interface MissionPlacement {
  closed: boolean;
  related: MissionScopeKeyValue[];
}

interface Tracked {
  nodeId: string;
  url: string;
  state: 'open' | 'closed';
}

/** Reads the objective records the way notes are filed, by scope key, so a mission finds its initiatives or epics. */
export class MissionPlacements {
  /**
   * For an epic, its related scopes are the open initiatives it is placed in, in every connection;
   * for an initiative, the open epics placed in it. A scope with no record is open and has no
   * related scopes. A scope is closed only when it has records and every one is closed.
   */
  static of(props: {
    connections: readonly ConnectionPlacements[];
    scope: MissionScopeKeyValue;
  }): MissionPlacement {
    const { scope } = props;
    const ownKind = scope.kind;
    const otherKind = ownKind === 'epic' ? 'initiative' : 'epic';
    const states: Tracked['state'][] = [];
    const related = new Map<string, MissionScopeKeyValue>();

    for (const { records } of props.connections) {
      const own = (ownKind === 'epic' ? records.epics : records.initiatives)
        .filter((record) =>
          MissionPlacements.matchesScope(ownKind, record, scope),
        )
        .map((record) => {
          states.push(record.state);
          return record.nodeId;
        });
      const otherRecords: readonly Tracked[] =
        otherKind === 'epic' ? records.epics : records.initiatives;
      const otherIds = records.placements
        .filter((placement) =>
          ownKind === 'epic'
            ? own.includes(placement.epicNodeId)
            : own.includes(placement.initiativeNodeId),
        )
        .map((placement) =>
          ownKind === 'epic'
            ? placement.initiativeNodeId
            : placement.epicNodeId,
        );

      for (const record of otherRecords) {
        const key = MissionScopeKey.of({ kind: otherKind, id: record.url });
        if (
          key !== null &&
          record.state === 'open' &&
          otherIds.includes(record.nodeId)
        ) {
          related.set(MissionPlacements.identity(key), key);
        }
      }
    }

    return {
      closed: states.length > 0 && states.every((state) => state === 'closed'),
      related: [...related.values()],
    };
  }

  /** The text two equal scope keys share. */
  static identity(key: MissionScopeKeyValue): string {
    return JSON.stringify([key.repository, key.kind, key.id]);
  }

  private static matchesScope(
    kind: MissionScopeKeyValue['kind'],
    record: Tracked,
    scope: MissionScopeKeyValue,
  ): boolean {
    const key = MissionScopeKey.of({ kind, id: record.url });
    return (
      key !== null &&
      MissionPlacements.identity(key) === MissionPlacements.identity(scope)
    );
  }
}
