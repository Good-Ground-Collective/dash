import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';
import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import type {
  ArtifactVersionInput,
  RecordVersionResult,
} from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const questionViolationSchema = z.object({
  code: z.literal('23503'),
  constraint: z.literal('artifact_question_id_agent_question_id_fk'),
});
const wrappedQuestionViolationSchema = z.object({
  cause: questionViolationSchema,
});

/** Thrown inside the transaction to roll it back, carrying the outcome to answer once it has. */
class RolledBack extends Error {
  override name = 'RolledBack';
  readonly result: RecordVersionResult;

  constructor(result: RecordVersionResult) {
    super(`Recording the version was rolled back: ${result.outcome}`);
    this.result = result;
  }
}

/** Records one version in one transaction, so no artifact row outlives a version that was not recorded. */
export class ArtifactRecording {
  static async record(props: {
    database: Database;
    input: ArtifactVersionInput;
  }): Promise<RecordVersionResult> {
    try {
      return await props.database.orm.transaction(async (transaction) => {
        const { result, created } = await ArtifactRecording.within(
          transaction,
          props.input,
        );
        if (created && result.outcome !== 'recorded') {
          throw new RolledBack(result);
        }
        return result;
      });
    } catch (error) {
      if (error instanceof RolledBack) {
        return error.result;
      }
      if (
        error instanceof Error &&
        ArtifactRecording.isUnknownQuestion(error)
      ) {
        return { outcome: 'unknownQuestion' };
      }
      throw error;
    }
  }

  private static async within(
    transaction: DatabaseExecutor,
    props: ArtifactVersionInput,
  ): Promise<{ result: RecordVersionResult; created: boolean }> {
    const [sameEnvelope] = await transaction
      .select()
      .from(artifactVersionTable)
      .where(eq(artifactVersionTable.id, props.versionId));
    if (sameEnvelope !== undefined) {
      return {
        result: await ArtifactRecording.duplicate({
          props,
          recorded: sameEnvelope,
          executor: transaction,
        }),
        created: false,
      };
    }

    const claimed = await ArtifactRecording.claimArtifact(transaction, props);
    if (claimed === null) {
      return { result: { outcome: 'foreignArtifact' }, created: false };
    }
    const { row: claimedRow, created } = claimed;
    const [versionRow] = await transaction
      .insert(artifactVersionTable)
      .values(ArtifactRecording.versionValues(props))
      .onConflictDoNothing()
      .returning();
    if (versionRow === undefined) {
      return {
        result: await ArtifactRecording.lostRace(transaction, props),
        created,
      };
    }
    await ArtifactRecording.addressComments(transaction, props);
    const artifact = await ArtifactRecording.moveToVersion(transaction, props);
    return {
      result: {
        outcome: 'recorded',
        artifact: ArtifactRows.artifact(artifact ?? claimedRow),
        version: ArtifactRows.version(versionRow),
      },
      created,
    };
  }

  private static versionValues(
    props: ArtifactVersionInput,
  ): typeof artifactVersionTable.$inferInsert {
    return {
      id: props.versionId,
      artifactId: props.artifactId,
      version: props.version,
      title: props.title,
      kind: props.kind,
      links: props.links,
      widths: props.widths,
      variants: props.variants,
      addresses: props.addresses,
    };
  }

  private static async lostRace(
    executor: DatabaseExecutor,
    props: ArtifactVersionInput,
  ): Promise<RecordVersionResult> {
    const [racing] = await executor
      .select()
      .from(artifactVersionTable)
      .where(eq(artifactVersionTable.id, props.versionId));
    return racing === undefined
      ? { outcome: 'conflict' }
      : ArtifactRecording.duplicate({ props, recorded: racing, executor });
  }

  private static isUnknownQuestion(error: Error): boolean {
    return (
      questionViolationSchema.safeParse(error).success ||
      wrappedQuestionViolationSchema.safeParse(error).success
    );
  }

  /** The artifact row for this principal, and whether this call created it; null when another principal owns the id. */
  private static async claimArtifact(
    executor: DatabaseExecutor,
    props: ArtifactVersionInput,
  ): Promise<{
    row: typeof artifactTable.$inferSelect;
    created: boolean;
  } | null> {
    const inserted = await executor
      .insert(artifactTable)
      .values({
        id: props.artifactId,
        serviceProfileId: props.principalId,
        sessionId: props.sessionId,
        agentId: props.agentId,
        questionId: props.questionId,
        title: props.title,
        kind: props.kind,
        links: props.links,
        latestVersion: props.version,
      })
      .onConflictDoNothing()
      .returning({ id: artifactTable.id });
    const [row] = await executor
      .select()
      .from(artifactTable)
      .where(eq(artifactTable.id, props.artifactId));
    return row?.serviceProfileId === props.principalId
      ? { row, created: inserted.length > 0 }
      : null;
  }

  private static async moveToVersion(
    executor: DatabaseExecutor,
    props: ArtifactVersionInput,
  ): Promise<typeof artifactTable.$inferSelect | undefined> {
    await executor
      .update(artifactTable)
      .set({
        title: props.title,
        kind: props.kind,
        links: props.links,
        latestVersion: props.version,
        questionId: sql`coalesce(${props.questionId}::uuid, ${artifactTable.questionId})`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(artifactTable.id, props.artifactId),
          lt(artifactTable.latestVersion, props.version),
        ),
      );
    const [row] = await executor
      .select()
      .from(artifactTable)
      .where(eq(artifactTable.id, props.artifactId));
    return row;
  }

  /** Marks the artifact's open comments that the version lists in `addresses` as addressed by it. Ids that name no open comment of this artifact change nothing. */
  private static async addressComments(
    executor: DatabaseExecutor,
    props: ArtifactVersionInput,
  ): Promise<void> {
    if (props.addresses.length === 0) {
      return;
    }
    await executor
      .update(artifactCommentTable)
      .set({
        status: 'addressed',
        addressedInVersion: props.version,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(artifactCommentTable.artifactId, props.artifactId),
          inArray(artifactCommentTable.id, props.addresses),
          eq(artifactCommentTable.status, 'open'),
        ),
      );
  }

  private static async duplicate(props: {
    props: ArtifactVersionInput;
    recorded: typeof artifactVersionTable.$inferSelect;
    executor: DatabaseExecutor;
  }): Promise<RecordVersionResult> {
    const { recorded } = props;
    if (
      recorded.artifactId !== props.props.artifactId ||
      recorded.version !== props.props.version
    ) {
      return { outcome: 'conflict' };
    }
    const [artifactRow] = await props.executor
      .select()
      .from(artifactTable)
      .where(eq(artifactTable.id, recorded.artifactId));
    if (artifactRow?.serviceProfileId !== props.props.principalId) {
      return { outcome: 'foreignArtifact' };
    }
    return {
      outcome: 'duplicate',
      artifact: ArtifactRows.artifact(artifactRow),
      version: ArtifactRows.version(recorded),
    };
  }
}
