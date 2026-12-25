import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';

import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactQuestionTable } from '#src/artifacts/repositories/artifact-question-links/artifact-questions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { ArtifactRecord } from '#src/artifacts/contracts/artifact-records.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** Reads and writes which questions an artifact is attached to. */
export class ArtifactQuestionLinks {
  /** The ids of the questions the artifact is attached to, oldest link first. */
  static async questionIdsOf(props: {
    executor: DatabaseExecutor;
    artifactId: string;
  }): Promise<string[]> {
    const rows = await props.executor
      .select({ questionId: artifactQuestionTable.questionId })
      .from(artifactQuestionTable)
      .where(eq(artifactQuestionTable.artifactId, props.artifactId))
      .orderBy(
        asc(artifactQuestionTable.createdAt),
        asc(artifactQuestionTable.questionId),
      );
    return rows.map(({ questionId }) => questionId);
  }

  /** The id of the newest open question the artifact is attached to among those asked by accounts `readerUserId` owns, who alone may read them, or null when there is none. */
  static async openQuestionOf(props: {
    executor: DatabaseExecutor;
    artifactId: string;
    readerUserId: string;
  }): Promise<string | null> {
    const [row] = await props.executor
      .select({ questionId: agentQuestionTable.id })
      .from(artifactQuestionTable)
      .innerJoin(
        agentQuestionTable,
        eq(agentQuestionTable.id, artifactQuestionTable.questionId),
      )
      .innerJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, agentQuestionTable.reportedBy),
      )
      .where(
        and(
          eq(serviceProfileTable.ownerUserId, props.readerUserId),
          eq(artifactQuestionTable.artifactId, props.artifactId),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .orderBy(desc(agentQuestionTable.openedAt), desc(agentQuestionTable.id))
      .limit(1);
    return row?.questionId ?? null;
  }

  /** The artifacts attached to the question, oldest first. */
  static async artifactsOf(props: {
    executor: DatabaseExecutor;
    questionId: string;
  }): Promise<ArtifactRecord[]> {
    const rows = await props.executor
      .select({ artifact: artifactTable })
      .from(artifactTable)
      .innerJoin(
        artifactQuestionTable,
        eq(artifactQuestionTable.artifactId, artifactTable.id),
      )
      .where(eq(artifactQuestionTable.questionId, props.questionId))
      .orderBy(asc(artifactTable.createdAt), asc(artifactTable.id));
    return rows.map(({ artifact }) => ArtifactRows.artifact(artifact));
  }

  /** Every link to any of the questions, oldest first, then by question id. */
  static async forQuestions(props: {
    executor: DatabaseExecutor;
    questionIds: string[];
  }): Promise<{ artifactId: string; questionId: string }[]> {
    return props.executor
      .select({
        artifactId: artifactQuestionTable.artifactId,
        questionId: artifactQuestionTable.questionId,
      })
      .from(artifactQuestionTable)
      .where(inArray(artifactQuestionTable.questionId, props.questionIds))
      .orderBy(
        asc(artifactQuestionTable.createdAt),
        asc(artifactQuestionTable.questionId),
      );
  }

  /** Every link of any of the artifacts, oldest first, then by question id, each with the ticket its question names, or null. */
  static async forArtifacts(props: {
    executor: DatabaseExecutor;
    artifactIds: string[];
  }): Promise<
    { artifactId: string; questionId: string; ticket: string | null }[]
  > {
    if (props.artifactIds.length === 0) {
      return [];
    }
    return props.executor
      .select({
        artifactId: artifactQuestionTable.artifactId,
        questionId: artifactQuestionTable.questionId,
        ticket: sql<
          string | null
        >`${agentQuestionTable.message}->'payload'->'links'->>'ticket'`,
      })
      .from(artifactQuestionTable)
      .innerJoin(
        agentQuestionTable,
        eq(agentQuestionTable.id, artifactQuestionTable.questionId),
      )
      .where(inArray(artifactQuestionTable.artifactId, props.artifactIds))
      .orderBy(
        asc(artifactQuestionTable.createdAt),
        asc(artifactQuestionTable.questionId),
      );
  }

  /** Links the principal's artifacts among `artifactIds` to the question, keeping what they are attached to already, and answers the ids that are attached to it afterwards. */
  static async link(props: {
    executor: DatabaseExecutor;
    principalId: string;
    artifactIds: string[];
    questionId: string;
  }): Promise<string[]> {
    const owned = await props.executor
      .select({ id: artifactTable.id })
      .from(artifactTable)
      .where(
        and(
          inArray(artifactTable.id, props.artifactIds),
          eq(artifactTable.serviceProfileId, props.principalId),
        ),
      );
    if (owned.length === 0) {
      return [];
    }

    await props.executor
      .insert(artifactQuestionTable)
      .values(
        owned.map(({ id }) => ({
          artifactId: id,
          questionId: props.questionId,
        })),
      )
      .onConflictDoNothing();
    return owned.map(({ id }) => id);
  }
}
