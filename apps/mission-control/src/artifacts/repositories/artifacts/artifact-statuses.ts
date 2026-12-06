import { and, asc, eq, isNull, ne } from 'drizzle-orm';

import type {
  ArtifactStatusKey,
  ArtifactStatusRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Reads the verdicts on a principal's settled versions that have not been delivered. */
export class ArtifactStatuses {
  /** The verdicts, oldest first and at most `limit`. */
  static async undelivered(props: {
    executor: DatabaseExecutor;
    principalId: string;
    limit: number;
  }): Promise<ArtifactStatusRecord[]> {
    const rows = await props.executor
      .select({
        version: artifactVersionTable,
        sessionId: artifactTable.sessionId,
      })
      .from(artifactVersionTable)
      .innerJoin(
        artifactTable,
        eq(artifactTable.id, artifactVersionTable.artifactId),
      )
      .where(ArtifactStatuses.waiting(props.principalId))
      .orderBy(
        asc(artifactVersionTable.createdAt),
        asc(artifactVersionTable.id),
      )
      .limit(props.limit);
    return rows.map((row) => ArtifactRows.status(row));
  }

  /** The key of every verdict, with no limit, reading only the columns a key is made from. */
  static async undeliveredKeys(props: {
    executor: DatabaseExecutor;
    principalId: string;
  }): Promise<ArtifactStatusKey[]> {
    const rows = await props.executor
      .select({
        versionId: artifactVersionTable.id,
        status: artifactVersionTable.status,
      })
      .from(artifactVersionTable)
      .innerJoin(
        artifactTable,
        eq(artifactTable.id, artifactVersionTable.artifactId),
      )
      .where(ArtifactStatuses.waiting(props.principalId));
    return rows.map((row) => ({
      versionId: row.versionId,
      state: row.status === 'accepted' ? 'accepted' : 'rejected',
    }));
  }

  private static waiting(principalId: string) {
    return and(
      eq(artifactTable.serviceProfileId, principalId),
      ne(artifactVersionTable.status, 'pending'),
      isNull(artifactVersionTable.statusDeliveredAt),
    );
  }
}
