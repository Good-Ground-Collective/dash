import { z } from 'zod';

import type { ViewerTimeZoneReader } from '#src/auth/repositories/viewer-time-zones/viewer-time-zone-reader.ts';
import type { ObjectiveAttentionReport } from '#src/objectives/contracts/objective-attention/objective-attention.ts';
import { objectiveStatusSchema } from '#src/objectives/contracts/objectives.ts';
import { ObjectiveHolding } from '#src/objectives/definitions/objective-holding/objective-holding.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveDependencyReader } from '#src/objectives/repositories/objective-dependencies/objective-dependency-reader.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type {
  ConnectionObjectives,
  ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { AttentionRules } from '#src/objectives/services/objective-attention/attention-rules.ts';
import { ObjectivesAssembly } from '#src/objectives/services/objectives-assembly/objectives-assembly.ts';

export interface ObjectiveAttention {
  /**
   * The stuck tickets of the initiative or epic `id`, as of `now` where `userId` is. Rejects with
   * `ObjectiveNotFoundError` when `id` is neither of the workspace's.
   */
  read(props: {
    userId: string;
    workspaceId: string;
    id: string;
    now: Date;
  }): Promise<ObjectiveAttentionReport>;
}

const storedObjectiveAttentionPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  overlayRepository: z.custom<Pick<ObjectiveOverlayRepository, 'listFor'>>(),
  dependencies: z.custom<ObjectiveDependencyReader>(),
  timeZones: z.custom<ViewerTimeZoneReader>(),
});

/**
 * Attention over every stored ticket of an objective, read from the connection
 * `ObjectiveHolding` takes it from. An initiative's epics are in the order its page lists them.
 */
export class StoredObjectiveAttention implements ObjectiveAttention {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly overlayRepository: Pick<
    ObjectiveOverlayRepository,
    'listFor'
  >;
  private readonly dependencies: ObjectiveDependencyReader;
  private readonly timeZones: ViewerTimeZoneReader;

  constructor(props: z.input<typeof storedObjectiveAttentionPropsSchema>) {
    const parsed = storedObjectiveAttentionPropsSchema.parse(props);
    this.reader = parsed.reader;
    this.overlayRepository = parsed.overlayRepository;
    this.dependencies = parsed.dependencies;
    this.timeZones = parsed.timeZones;
  }

  async read(props: {
    userId: string;
    workspaceId: string;
    id: string;
    now: Date;
  }): Promise<ObjectiveAttentionReport> {
    const connections = await this.reader.recordsFor({
      workspaceId: props.workspaceId,
    });
    const chosen = ObjectiveHolding.recordOf(connections, props.id);
    if (chosen === null) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }

    const { connection, level, record } = chosen;
    const epics =
      level === 'epic'
        ? [{ id: record.nodeId, title: record.title }]
        : await this.epicsOfInitiative({ ...props, connection });
    const [edges, timeZone] = await Promise.all([
      this.dependencies.edgesFor({
        workspaceId: props.workspaceId,
        connectionId: connection.connectionId,
      }),
      this.timeZones.zoneOf({ personId: props.userId }),
    ]);

    return {
      items: AttentionRules.items({
        epics,
        tickets: connection.records.tickets,
        edges,
        now: props.now,
        timeZone,
      }),
      incomplete: StoredObjectiveAttention.incomplete(connection, epics),
    };
  }

  /** The epics as the initiative's page orders them, which the workspace's overlays take part in. */
  private async epicsOfInitiative(props: {
    workspaceId: string;
    id: string;
    now: Date;
    connection: ConnectionObjectives;
  }): Promise<{ id: string; title: string }[]> {
    const { initiatives } = ObjectivesAssembly.assemble({
      connections: ObjectivesAssembly.overlaid({
        connections: [props.connection],
        overlays: await this.overlayRepository.listFor({
          workspaceId: props.workspaceId,
        }),
      }),
      statuses: objectiveStatusSchema.options,
      now: props.now,
    });
    return initiatives.find(({ id }) => id === props.id)?.epics ?? [];
  }

  /** A truncated read may have missed tickets of any epic on the connection. */
  private static incomplete(
    connection: ConnectionObjectives,
    epics: readonly { id: string; title: string }[],
  ): ObjectiveAttentionReport['incomplete'] {
    if (connection.truncated !== true) {
      return [];
    }
    return epics.map(({ id, title }) => ({
      epicId: id,
      epicTitle: title,
      read: connection.records.tickets.filter(
        ({ epicNodeId }) => epicNodeId === id,
      ).length,
      total: null,
    }));
  }
}
