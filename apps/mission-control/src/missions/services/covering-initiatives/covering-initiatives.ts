import type { CoveringInitiative } from '#src/missions/contracts/objective-mission.ts';
import {
  type ObjectiveMissionMatch,
  ObjectiveMissionScope,
} from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import type { ConnectionObjectives } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

/** An initiative an epic is placed in, with what finds its mission snapshots. */
export interface PlacedInitiative {
  initiative: CoveringInitiative;
  match: ObjectiveMissionMatch;
}

/** The initiatives whose mission may run over an epic, from every connection's placements. */
export class CoveringInitiatives {
  /**
   * None for an initiative, an epic standing alone, or a placing initiative of an unknown URL
   * shape.
   */
  static of(props: {
    connections: readonly ConnectionObjectives[];
    epicId: string;
  }): PlacedInitiative[] {
    return props.connections.flatMap(({ provider, records }) => {
      const placing = new Set(
        records.placements
          .filter(({ epicNodeId }) => epicNodeId === props.epicId)
          .map(({ initiativeNodeId }) => initiativeNodeId),
      );
      return records.initiatives
        .filter(({ nodeId }) => placing.has(nodeId))
        .flatMap(({ nodeId, title, url }) => {
          const match = ObjectiveMissionScope.of({
            provider,
            level: 'initiative',
            url,
          });
          return match === null
            ? []
            : [
                {
                  initiative: {
                    kind: 'initiative' as const,
                    id: nodeId,
                    title,
                  },
                  match,
                },
              ];
        });
    });
  }
}
