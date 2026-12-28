import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import type { ArtifactCommentDelivery } from '#src/artifacts/contracts/artifact-comment-records.ts';
import { ArtifactCommentRows } from '#src/artifacts/repositories/artifact-comments/artifact-comment-rows.ts';
import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';
import { artifactQuestionTable } from '#src/artifacts/repositories/artifact-question-links/artifact-questions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/**
 * Reads the comments on a principal's artifacts that have not been delivered to the agent's inbox,
 * and marks them delivered.
 */
export class ArtifactCommentDeliveries {
  /** The comments, oldest first and at most `limit`. */
  static async undelivered(props: {
    executor: DatabaseExecutor;
    principalId: string;
    limit: number;
  }): Promise<ArtifactCommentDelivery[]> {
    const rows = await props.executor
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

  /**
   * Marks the comments among `commentIds` on the principal's artifacts as delivered, and answers
   * the ids it marked.
   */
  static async markDelivered(props: {
    executor: DatabaseExecutor;
    principalId: string;
    commentIds: string[];
  }): Promise<string[]> {
    const delivered = await props.executor
      .update(artifactCommentTable)
      .set({ deliveredAt: new Date() })
      .where(
        and(
          inArray(artifactCommentTable.id, props.commentIds),
          isNull(artifactCommentTable.deliveredAt),
          inArray(
            artifactCommentTable.artifactId,
            props.executor
              .select({ id: artifactTable.id })
              .from(artifactTable)
              .where(eq(artifactTable.serviceProfileId, props.principalId)),
          ),
        ),
      )
      .returning({ id: artifactCommentTable.id });
    return delivered.map(({ id }) => id);
  }
}
