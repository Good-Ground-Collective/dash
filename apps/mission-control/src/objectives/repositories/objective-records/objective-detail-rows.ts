import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';

import type { DetailRecord } from '#src/objectives/contracts/objective-records.ts';
import type { objectiveDetailTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';

type DetailRow = InferSelectModel<typeof objectiveDetailTable>;
type StoredDetailRow = InferInsertModel<typeof objectiveDetailTable>;

/** An objective's description, Engineer and sandbox mark as the `objective_detail` columns hold them, and back. */
export class ObjectiveDetailRows {
  static stored(props: {
    detail: DetailRecord;
    connectionId: string;
    syncedAt: Date;
  }): StoredDetailRow {
    const { detail } = props;
    return {
      connectionId: props.connectionId,
      syncedAt: props.syncedAt,
      nodeId: detail.nodeId,
      level: detail.level,
      description: detail.description,
      engineerName: detail.engineer?.name ?? null,
      engineerAvatarUrl: detail.engineer?.avatarUrl ?? null,
      engineerSource: detail.engineer?.source ?? null,
      engineerInherited: detail.engineer?.inherited ?? null,
      sandbox: detail.sandbox,
    };
  }

  static record(row: DetailRow): DetailRecord {
    const { engineerName, engineerSource, engineerInherited } = row;
    return {
      nodeId: row.nodeId,
      level: row.level,
      description: row.description,
      sandbox: row.sandbox,
      engineer:
        engineerName === null ||
        engineerSource === null ||
        engineerInherited === null
          ? null
          : {
              name: engineerName,
              avatarUrl: row.engineerAvatarUrl,
              source: engineerSource,
              inherited: engineerInherited,
            },
    };
  }
}
