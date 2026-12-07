import { and, eq } from 'drizzle-orm';

import type { ArtifactCommentTextAnchor } from '#src/artifacts/contracts/artifact-comment-records.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The version of an artifact a comment is made on. An artifact may change kind between versions, so a comment is judged by its own version's kind. */
export class CommentedVersions {
  /** Whether the comment's anchors suit the version it was made on: a text anchor only on a `document` version, which must exist. */
  static async allowsAnchors(
    executor: DatabaseExecutor,
    props: {
      artifactId: string;
      version: number;
      textAnchor: ArtifactCommentTextAnchor | null;
    },
  ): Promise<boolean> {
    if (props.textAnchor === null) {
      return true;
    }

    const [commented] = await executor
      .select({ kind: artifactVersionTable.kind })
      .from(artifactVersionTable)
      .where(
        and(
          eq(artifactVersionTable.artifactId, props.artifactId),
          eq(artifactVersionTable.version, props.version),
        ),
      );
    return commented?.kind === 'document';
  }
}
