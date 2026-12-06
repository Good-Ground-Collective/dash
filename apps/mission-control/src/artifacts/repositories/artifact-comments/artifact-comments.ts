import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  ArtifactCommentAnchor,
  ArtifactCommentRecord,
} from '#src/artifacts/contracts/artifact-comment-records.ts';
import { ArtifactCommentRows } from '#src/artifacts/repositories/artifact-comments/artifact-comment-rows.ts';
import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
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
  ownerUserId: string;
  artifactId: string;
  version: number;
  variantKey: string | null;
  body: string;
  anchor: ArtifactCommentAnchor | null;
}

/** How posting ended. `notFound` means the artifact does not exist or its principal belongs to someone else. */
export type PostCommentResult =
  | { outcome: 'posted'; comment: ArtifactCommentRecord }
  | { outcome: 'notFound' };

/** How resolving ended. `alreadyResolved` carries the comment as it stands. `notFound` covers a comment that is not on that artifact and an artifact that is not the owner's. */
export type ResolveCommentResult =
  | {
      outcome: 'resolved' | 'alreadyResolved';
      comment: ArtifactCommentRecord;
    }
  | { outcome: 'notFound' };

export interface ArtifactComments {
  /** Stores a comment as the artifact's next numbered one, `open` and not yet delivered. Numbers count from 1 per artifact and are never reused. */
  post(props: ArtifactCommentInput): Promise<PostCommentResult>;
  /** Every comment on the artifact, oldest first, or null when the artifact is not one of `ownerUserId`'s. */
  listForOwner(props: {
    ownerUserId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[] | null>;
  /** Closes a comment whatever its status, keeping the version that addressed it. */
  resolve(props: {
    ownerUserId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ResolveCommentResult>;
  /** How many comments are `open` on each of the artifacts, counting 0 for one with none. Which artifacts a person may see is the caller's to decide. */
  openCounts(props: { artifactIds: string[] }): Promise<Map<string, number>>;
}

export class DrizzleArtifactComments implements ArtifactComments {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactCommentsPropsSchema>) {
    this.database = drizzleArtifactCommentsPropsSchema.parse(props).database;
  }

  async post(props: ArtifactCommentInput): Promise<PostCommentResult> {
    return this.database.orm.transaction(async (transaction) => {
      const [artifact] = await DrizzleArtifactComments.ownedArtifact(
        transaction,
        props,
      ).for('update', { of: artifactTable });
      if (artifact === undefined) {
        return { outcome: 'notFound' };
      }

      const [latest] = await transaction
        .select({
          highest: sql<number>`coalesce(max(${artifactCommentTable.number}), 0)`,
        })
        .from(artifactCommentTable)
        .where(eq(artifactCommentTable.artifactId, props.artifactId));
      await transaction.insert(artifactCommentTable).values({
        id: props.id,
        artifactId: props.artifactId,
        version: props.version,
        variantKey: props.variantKey,
        authorUserId: props.ownerUserId,
        body: props.body,
        anchor: props.anchor,
        number: (latest?.highest ?? 0) + 1,
      });

      const [comment] = await DrizzleArtifactComments.read(transaction).where(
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

  async listForOwner(props: {
    ownerUserId: string;
    artifactId: string;
  }): Promise<ArtifactCommentRecord[] | null> {
    const [artifact] = await DrizzleArtifactComments.ownedArtifact(
      this.database.orm,
      props,
    );
    if (artifact === undefined) {
      return null;
    }
    const rows = await DrizzleArtifactComments.read(this.database.orm)
      .where(eq(artifactCommentTable.artifactId, props.artifactId))
      .orderBy(asc(artifactCommentTable.number));
    return rows.map((row) => ArtifactCommentRows.record(row));
  }

  async resolve(props: {
    ownerUserId: string;
    artifactId: string;
    commentId: string;
  }): Promise<ResolveCommentResult> {
    return this.database.orm.transaction(async (transaction) => {
      const [artifact] = await DrizzleArtifactComments.ownedArtifact(
        transaction,
        props,
      );
      if (artifact === undefined) {
        return { outcome: 'notFound' };
      }

      const resolved = await transaction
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

      const [comment] = await DrizzleArtifactComments.read(transaction).where(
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

  async openCounts(props: {
    artifactIds: string[];
  }): Promise<Map<string, number>> {
    return DrizzleArtifactComments.openCountsIn({
      executor: this.database.orm,
      artifactIds: props.artifactIds,
    });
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

  private static ownedArtifact(
    executor: DatabaseExecutor,
    props: { ownerUserId: string; artifactId: string },
  ) {
    return executor
      .select({ id: artifactTable.id })
      .from(artifactTable)
      .innerJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, artifactTable.serviceProfileId),
      )
      .where(
        and(
          eq(artifactTable.id, props.artifactId),
          eq(serviceProfileTable.ownerUserId, props.ownerUserId),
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
