import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  ArtifactCommentAnchor,
  ArtifactCommentDelivery,
  ArtifactCommentRecord,
  ArtifactCommentTextAnchor,
} from '#src/artifacts/contracts/artifact-comment-records.ts';
import { ArtifactCommentRows } from '#src/artifacts/repositories/artifact-comments/artifact-comment-rows.ts';
import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';
import { artifactQuestionTable } from '#src/artifacts/repositories/artifact-question-links/artifact-questions-table.ts';
import { CommentedVersions } from '#src/artifacts/repositories/artifact-comments/commented-versions.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';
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
  textAnchor: ArtifactCommentTextAnchor | null;
}

/** How posting ended. `notFound` means the artifact does not exist or its principal belongs to someone else. `textAnchorNotAllowed` means the comment carries a text anchor but the version it was made on is not a `document`; nothing is stored. */
export type PostCommentResult =
  | { outcome: 'posted'; comment: ArtifactCommentRecord }
  | { outcome: 'notFound' }
  | { outcome: 'textAnchorNotAllowed' };

/** How resolving ended. `alreadyResolved` carries the comment as it stands. `notFound` covers a comment that is not on that artifact and an artifact that is not the owner's. */
export type ResolveCommentResult =
  | {
      outcome: 'resolved' | 'alreadyResolved';
      comment: ArtifactCommentRecord;
    }
  | { outcome: 'notFound' };

export interface ArtifactComments {
  /** Stores a comment as the artifact's next numbered one, `open` and not yet delivered; refuses a text anchor on a version that is not a `document`. Numbers count from 1 per artifact and are never reused. */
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
  /** The comments on the principal's artifacts that have not been delivered, oldest first and at most `limit`. It changes nothing, so a comment not acknowledged comes back on the next call. */
  undelivered(props: {
    principalId: string;
    limit: number;
  }): Promise<ArtifactCommentDelivery[]>;
  /** Marks the comments among `commentIds` on the principal's artifacts as delivered, and answers the ids it marked. A comment on another principal's artifact, or delivered already, is left out. */
  markDelivered(props: {
    principalId: string;
    commentIds: string[];
  }): Promise<string[]>;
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
      if (!(await CommentedVersions.allowsAnchors(transaction, props))) {
        return { outcome: 'textAnchorNotAllowed' };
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
        textAnchor: props.textAnchor,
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

  async undelivered(props: {
    principalId: string;
    limit: number;
  }): Promise<ArtifactCommentDelivery[]> {
    const rows = await this.database.orm
      .select({
        comment: artifactCommentTable,
        authorName: userTable.name,
        sessionId: artifactTable.sessionId,
        questionId: sql<string | null>`(
          select ${agentQuestionTable.id}
          from ${artifactQuestionTable}
          inner join ${agentQuestionTable}
            on ${agentQuestionTable.id} = ${artifactQuestionTable.questionId}
          where ${artifactQuestionTable.artifactId} = ${artifactTable.id}
            and ${agentQuestionTable.status} = 'open'
          order by ${agentQuestionTable.openedAt} desc, ${agentQuestionTable.id} desc
          limit 1
        )`,
      })
      .from(artifactCommentTable)
      .innerJoin(userTable, eq(userTable.id, artifactCommentTable.authorUserId))
      .innerJoin(
        artifactTable,
        eq(artifactTable.id, artifactCommentTable.artifactId),
      )
      .where(
        and(
          eq(artifactTable.serviceProfileId, props.principalId),
          isNull(artifactCommentTable.deliveredAt),
        ),
      )
      .orderBy(
        asc(artifactCommentTable.createdAt),
        asc(artifactCommentTable.id),
      )
      .limit(props.limit);
    return rows.map((row) => ({
      comment: ArtifactCommentRows.record(row),
      sessionId: row.sessionId,
      questionId: row.questionId,
    }));
  }

  async markDelivered(props: {
    principalId: string;
    commentIds: string[];
  }): Promise<string[]> {
    if (props.commentIds.length === 0) {
      return [];
    }
    const delivered = await this.database.orm
      .update(artifactCommentTable)
      .set({ deliveredAt: new Date() })
      .where(
        and(
          inArray(artifactCommentTable.id, props.commentIds),
          isNull(artifactCommentTable.deliveredAt),
          inArray(
            artifactCommentTable.artifactId,
            this.database.orm
              .select({ id: artifactTable.id })
              .from(artifactTable)
              .where(eq(artifactTable.serviceProfileId, props.principalId)),
          ),
        ),
      )
      .returning({ id: artifactCommentTable.id });
    return delivered.map(({ id }) => id);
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
