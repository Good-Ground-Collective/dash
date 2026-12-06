import { and, asc, eq, isNull, ne } from 'drizzle-orm';

import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Which settled versions have a verdict that never reached whatever waits on the artifact, and recording that one has. */
export class ArtifactVerdictDeliveries {
  /** Records the verdict as told. True when this call recorded it, false when the version is pending, is not found, or was recorded before. */
  static async markDelivered(props: {
    executor: DatabaseExecutor;
    versionId: string;
  }): Promise<boolean> {
    const marked = await props.executor
      .update(artifactVersionTable)
      .set({ verdictDeliveredAt: new Date() })
      .where(
        and(
          eq(artifactVersionTable.id, props.versionId),
          ne(artifactVersionTable.status, 'pending'),
          isNull(artifactVersionTable.verdictDeliveredAt),
        ),
      )
      .returning({ id: artifactVersionTable.id });
    return marked.length > 0;
  }

  /** The settled versions whose verdict was not told, oldest first and at most `limit`, each with its artifact. */
  static async undelivered(props: {
    executor: DatabaseExecutor;
    limit: number;
  }): Promise<{ artifact: ArtifactRecord; version: ArtifactVersionRecord }[]> {
    const rows = await props.executor
      .select({ artifact: artifactTable, version: artifactVersionTable })
      .from(artifactVersionTable)
      .innerJoin(
        artifactTable,
        eq(artifactTable.id, artifactVersionTable.artifactId),
      )
      .where(
        and(
          ne(artifactVersionTable.status, 'pending'),
          isNull(artifactVersionTable.verdictDeliveredAt),
        ),
      )
      .orderBy(
        asc(artifactVersionTable.createdAt),
        asc(artifactVersionTable.id),
      )
      .limit(props.limit);
    return rows.map((row) => ({
      artifact: ArtifactRows.artifact(row.artifact),
      version: ArtifactRows.version(row.version),
    }));
  }
}
