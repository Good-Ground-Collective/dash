import type { FieldMapping } from '#lib/api/field-mapping/field-mapping-contracts.ts';
import type { StatusStageList } from '#lib/api/status-stages/status-stage-contracts.ts';

/** One connection's status lists, then the mapping of each of its organizations or spaces. */
export interface TrackerConnection {
  connectionId: string;
  lists: StatusStageList[];
  mappings: FieldMapping[];
}

/**
 * Sorts what the page shows by connection. A connection with only one of the two still shows.
 */
export class TrackerConnections {
  static of(props: {
    lists: readonly StatusStageList[];
    mappings: readonly FieldMapping[];
  }): TrackerConnection[] {
    const ids = new Set(
      [...props.lists, ...props.mappings].map(
        ({ connectionId }) => connectionId,
      ),
    );
    return [...ids].map((connectionId) => ({
      connectionId,
      lists: props.lists.filter((list) => list.connectionId === connectionId),
      mappings: props.mappings.filter(
        (mapping) => mapping.connectionId === connectionId,
      ),
    }));
  }
}
