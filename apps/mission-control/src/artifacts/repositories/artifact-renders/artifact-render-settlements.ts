import { and, asc, eq, exists, inArray, notExists } from 'drizzle-orm';

import type { ArtifactKind } from '#src/artifacts/contracts/artifact-records.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The kinds a browser draws, whose versions wait on their renders. */
export const drawnKinds = [
  'html',
  'markdown',
  'document',
  'mermaid',
] as const satisfies readonly ArtifactKind[];

/** Which versions are waiting to be settled although every render they have has ended. */
export class ArtifactRenderSettlements {
  /** The ids of the pending HTML, Markdown and Mermaid versions that have renders, none of them pending, oldest first and at most `limit`. */
  static async withEndedRenders(props: {
    executor: DatabaseExecutor;
    limit: number;
  }): Promise<string[]> {
    const { executor } = props;
    const rows = await executor
      .select({ id: artifactVersionTable.id })
      .from(artifactVersionTable)
      .where(
        and(
          eq(artifactVersionTable.status, 'pending'),
          inArray(artifactVersionTable.kind, [...drawnKinds]),
          exists(
            executor
              .select({ id: artifactRenderTable.id })
              .from(artifactRenderTable)
              .where(
                eq(artifactRenderTable.versionId, artifactVersionTable.id),
              ),
          ),
          notExists(
            executor
              .select({ id: artifactRenderTable.id })
              .from(artifactRenderTable)
              .where(
                and(
                  eq(artifactRenderTable.versionId, artifactVersionTable.id),
                  eq(artifactRenderTable.status, 'pending'),
                ),
              ),
          ),
        ),
      )
      .orderBy(
        asc(artifactVersionTable.createdAt),
        asc(artifactVersionTable.id),
      )
      .limit(props.limit);
    return rows.map(({ id }) => id);
  }
}
