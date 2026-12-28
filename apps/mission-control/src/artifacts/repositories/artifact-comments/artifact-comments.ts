import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  ArtifactCommentAnchor,
  ArtifactCommentDelivery,
  ArtifactCommentRecord,
  ArtifactCommentTextAnchor,
} from '#src/artifacts/contracts/artifact-comment-records.ts';
import { ArtifactCommentDeliveries } from '#src/artifacts/repositories/artifact-comments/artifact-comment-deliveries.ts';
import { ArtifactCommentRows } from '#src/artifacts/repositories/artifact-comments/artifact-comment-rows.ts';
import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';
import { CommentedVersions } from '#src/artifacts/repositories/artifact-comments/commented-versions.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleArtifactCommentsPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A comment as its author wrote it, with the `id` that will be its envelope id. */
export interface ArtifactCommentInput {
  id: string;
  workspaceId: string;
  authorUserId: string;
  artifactId: string;
  version: number;
  variantKey: string | null;
  body: string;
  anchor: ArtifactCommentAnchor | null;
  textAnchor: ArtifactCommentTextAnchor | null;
}

/** How posting ended. `notFound` means the artifact does not exist or belongs to another workspace. `textAnchorNotAllowed` means the comment carries a text anchor but the version it was made on is not a `document`; nothing is stored. */
export type PostCommentResult =
  | { outcome: 'posted'; comment: ArtifactCommentRecord }
  | { outcome: 'notFound' }
  | { outcome: 'textAnchorNotAllowed' };

/** How resolving ended. `alreadyResolved` carries the comment as it stands. `notFound` covers a comment that is not on that artifact and an artifact that is not the workspace's. */
export type ResolveCommentResult =
  | {
      outcome: 'resolved' | 'alreadyResolved';
      comment: ArtifactCommentRecord;
    }
  | { outcome: 'notFound' };

export interface ArtifactComments {
  /** Stores a comment as the artifact's next numbered one, `open` and not yet delivered; refuses a text anchor on a version that is not a `document`. Numbers count from 1 per artifact and are never reused. */
  post(props: ArtifactCommentInput): Promise<PostCommentResult>;
  /** Every comment on the artifact, oldest first, or null when the artifact is not one of the workspace's. */
  listInWorkspace(props: {
    workspaceId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[] | null>;
  /** Closes a comment whatever its status, keeping the version that addressed it. */
  resolve(props: {
    workspaceId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ResolveCommentResult>;
  /** The comments on the principal's artifacts that have not been delivered, oldest first and at most `limit`. It changes nothing, so a comment not acknowledged comes back on the next call. */
  undelivered(props: {
    workspaceId: string;
    principalId: string;
    limit: number;
  }): Promise<ArtifactCommentDelivery[]>;
  /** Marks the comments among `commentIds` on the principal's artifacts as delivered, and answers the ids it marked. A comment on another principal's artifact, or delivered already, is left out. */
  markDelivered(props: {
    workspaceId: string;
    principalId: string;
    commentIds: string[];
  }): Promise<string[]>;
  /** How many comments are `open` on each of the artifacts, counting 0 for one with none. Which artifacts a person may see is the caller's to decide. */
  openCounts(props: {
    workspaceId: string;
    artifactIds: string[];
  }): Promise<Map<string, number>>;
}

export class DrizzleArtifactComments implements ArtifactComments {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactCommentsPropsSchema>) {
    this.database = drizzleArtifactCommentsPropsSchema.parse(props).database;
  }

  async post(props: ArtifactCommentInput): Promise<PostCommentResult> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const [artifact] = await DrizzleArtifactComments.workspaceArtifact(
        tx,
        props,
      ).for('update', { of: artifactTable });
      if (artifact === undefined) {
        return { outcome: 'notFound' };
      }
      if (!(await CommentedVersions.allowsAnchors(tx, props))) {
        return { outcome: 'textAnchorNotAllowed' };
      }

      const [latest] = await tx
        .select({
          highest: sql<number>`coalesce(max(${artifactCommentTable.number}), 0)`,
        })
        .from(artifactCommentTable)
        .where(eq(artifactCommentTable.artifactId, props.artifactId));
      await tx.insert(artifactCommentTable).values({
        id: props.id,
        artifactId: props.artifactId,
        version: props.version,
        variantKey: props.variantKey,
        authorUserId: props.authorUserId,
        body: props.body,
        anchor: props.anchor,
        textAnchor: props.textAnchor,
        number: (latest?.highest ?? 0) + 1,
      });

      const [comment] = await DrizzleArtifactComments.read(tx).where(
        eq(artifactCommentTable.id, props.id),
      );
      if (comment === undefined) {
        throw new TypeError('The comment just stored cannot be read back');
      }
      return {
        outcome: 'posted',
        comment: ArtifactCommentRows.record(comment),
      };
    });
  }

  async listInWorkspace(props: {
    workspaceId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[] | null> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const [artifact] = await DrizzleArtifactComments.workspaceArtifact(
        tx,
        props,
      );
      if (artifact === undefined) {
        return null;
      }
      const rows = await DrizzleArtifactComments.read(tx)
        .where(eq(artifactCommentTable.artifactId, props.artifactId))
        .orderBy(asc(artifactCommentTable.number));
      return rows.map((row) => ArtifactCommentRows.record(row));
    });
  }

  async resolve(props: {
    workspaceId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ResolveCommentResult> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const [artifact] = await DrizzleArtifactComments.workspaceArtifact(
        tx,
        props,
      );
      if (artifact === undefined) {
        return { outcome: 'notFound' };
      }

      const resolved = await tx
        .update(artifactCommentTable)
        .set({ status: 'resolved', updatedAt: sql`now()` })
        .where(
          and(
            eq(artifactCommentTable.id, props.commentId),
            eq(artifactCommentTable.artifactId, props.artifactId),
            inArray(artifactCommentTable.status, ['open', 'addressed']),
          ),
        )
        .returning({ id: artifactCommentTable.id });

      const [comment] = await DrizzleArtifactComments.read(tx).where(
        and(
          eq(artifactCommentTable.id, props.commentId),
          eq(artifactCommentTable.artifactId, props.artifactId),
        ),
      );
      if (comment === undefined) {
        return { outcome: 'notFound' };
      }
      return {
        outcome: resolved.length > 0 ? 'resolved' : 'alreadyResolved',
        comment: ArtifactCommentRows.record(comment),
      };
    });
  }

  async undelivered(props: {
    workspaceId: string;
    principalId: string;
    limit: number;
  }): Promise<ArtifactCommentDelivery[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      ArtifactCommentDeliveries.undelivered({ executor: tx, ...props }),
    );
  }

  async markDelivered(props: {
    workspaceId: string;
    principalId: string;
    commentIds: string[];
  }): Promise<string[]> {
    if (props.commentIds.length === 0) {
      return [];
    }
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      ArtifactCommentDeliveries.markDelivered({ executor: tx, ...props }),
    );
  }

  async openCounts(props: {
    workspaceId: string;
    artifactIds: string[];
  }): Promise<Map<string, number>> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      DrizzleArtifactComments.openCountsIn({
        executor: tx,
        artifactIds: props.artifactIds,
      }),
    );
  }

  /** `openCounts` read through `executor`, so a caller inside a transaction sees what it has written. */
  static async openCountsIn(props: {
    executor: DatabaseExecutor;
    artifactIds: string[];
  }): Promise<Map<string, number>> {
    const counts = new Map(props.artifactIds.map((id) => [id, 0]));
    if (props.artifactIds.length === 0) {
      return counts;
    }
    const rows = await props.executor
      .select({
        artifactId: artifactCommentTable.artifactId,
        open: sql<number>`count(*)::int`,
      })
      .from(artifactCommentTable)
      .where(
        and(
          inArray(artifactCommentTable.artifactId, props.artifactIds),
          eq(artifactCommentTable.status, 'open'),
        ),
      )
      .groupBy(artifactCommentTable.artifactId);
    for (const row of rows) {
      counts.set(row.artifactId, row.open);
    }
    return counts;
  }

  private static workspaceArtifact(
    executor: DatabaseExecutor,
    props: { workspaceId: string; artifactId: string },
  ) {
    return executor
      .select({ id: artifactTable.id })
      .from(artifactTable)
      .where(
        and(
          eq(artifactTable.id, props.artifactId),
          eq(artifactTable.workspaceId, props.workspaceId),
        ),
      );
  }

  private static read(executor: DatabaseExecutor) {
    return executor
      .select({
        comment: artifactCommentTable,
        authorName: userTable.name,
      })
      .from(artifactCommentTable)
      .innerJoin(
        userTable,
        eq(userTable.id, artifactCommentTable.authorUserId),
      );
  }
}
