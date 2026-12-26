import { z } from 'zod';

import {
  type ObjectiveResponse,
  objectiveStatusSchema,
} from '#src/objectives/contracts/objectives.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { ObjectivesAssembly } from '#src/objectives/services/objectives-assembly/objectives-assembly.ts';

export interface ObjectiveLookup {
  /** The initiative or epic with its connection. Rejects with `ObjectiveNotFoundError` when `id` is neither of the workspace's. */
  read(props: { workspaceId: string; id: string }): Promise<ObjectiveResponse>;
}

const storedObjectiveLookupPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  overlayRepository: z.custom<Pick<ObjectiveOverlayRepository, 'listFor'>>(),
});

/**
 * One objective from the workspace's whole tree, with the workspace's overlays. Every status is assembled, because filtering
 * by status hides the active epics of a parked initiative. An initiative wins over an epic,
 * and an epic listed under several initiatives is taken from the first in list order.
 */
export class StoredObjectiveLookup implements ObjectiveLookup {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly overlayRepository: Pick<
    ObjectiveOverlayRepository,
    'listFor'
  >;

  constructor(props: z.input<typeof storedObjectiveLookupPropsSchema>) {
    const { reader, overlayRepository } =
      storedObjectiveLookupPropsSchema.parse(props);
    this.reader = reader;
    this.overlayRepository = overlayRepository;
  }

  async read(props: {
    workspaceId: string;
    id: string;
  }): Promise<ObjectiveResponse> {
    const [records, overlays] = await Promise.all([
      this.reader.recordsFor({ workspaceId: props.workspaceId }),
      this.overlayRepository.listFor({ workspaceId: props.workspaceId }),
    ]);
    const { initiatives, connections } = ObjectivesAssembly.assemble({
      connections: ObjectivesAssembly.overlaid({
        connections: records,
        overlays,
      }),
      statuses: objectiveStatusSchema.options,
      now: new Date(),
    });

    const objective =
      initiatives.find(({ id }) => id === props.id) ??
      initiatives
        .flatMap(({ epics }) => epics)
        .find(({ id }) => id === props.id);
    if (objective === undefined) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }

    return {
      objective,
      connection:
        connections.find(({ id }) => id === objective.connectionId) ?? null,
    };
  }
}
