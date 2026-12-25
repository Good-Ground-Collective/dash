import type { ObjectiveDetailReport } from '#src/objectives/contracts/objective-detail.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';

export interface ObjectiveDetail {
  /** The description and Engineer of the objective. Rejects with `ObjectiveNotFoundError` when `id` is no initiative or epic of the workspace's. */
  read(props: {
    workspaceId: string;
    id: string;
  }): Promise<ObjectiveDetailReport>;
}

/** An objective's description and Engineer, read from the workspace's connections. */
export class StoredObjectiveDetail implements ObjectiveDetail {
  private readonly reader: Pick<ObjectiveRecordReader, 'detailFor'>;

  constructor(props: { reader: Pick<ObjectiveRecordReader, 'detailFor'> }) {
    this.reader = props.reader;
  }

  async read(props: {
    workspaceId: string;
    id: string;
  }): Promise<ObjectiveDetailReport> {
    const detail = await this.reader.detailFor({
      workspaceId: props.workspaceId,
      nodeId: props.id,
    });
    if (detail === null) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }
    return { description: detail.description, engineer: detail.engineer };
  }
}
