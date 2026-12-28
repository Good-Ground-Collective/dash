import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import type { SettleVersionResult } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Gives a pending version its verdict, once. */
export class ArtifactSettling {
  /** The artifact's workspace is read in the settling transaction, so nothing is left to fail once the verdict is committed. */
  static async settle(props: {
    database: Database;
    versionId: string;
    set: Pick<typeof artifactVersionTable.$inferInsert, 'status' | 'problems'>;
  }): Promise<SettleVersionResult> {
    return props.database.system.transaction(async (transaction) => {
      const [updated] = await transaction
        .update(artifactVersionTable)
        .set(props.set)
        .where(
          and(
            eq(artifactVersionTable.id, props.versionId),
            eq(artifactVersionTable.status, 'pending'),
          ),
        )
        .returning();
      if (updated === undefined) {
        const [existing] = await transaction
          .select()
          .from(artifactVersionTable)
          .where(eq(artifactVersionTable.id, props.versionId));
        return existing === undefined
          ? { outcome: 'notFound' }
          : {
              outcome: 'alreadySettled',
              version: ArtifactRows.version(existing),
            };
      }

      const [artifact] = await transaction
        .select({ workspaceId: artifactTable.workspaceId })
        .from(artifactTable)
        .where(eq(artifactTable.id, updated.artifactId));
      return {
        outcome: 'settled',
        version: ArtifactRows.version(updated),
        workspaceId: z.string().parse(artifact?.workspaceId),
      };
    });
  }
}
