import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';

import type {
  ArtifactHistory,
  ArtifactKind,
  ArtifactLinks,
  ArtifactProblem,
  ArtifactRecord,
  ArtifactStatusKey,
  ArtifactStatusRecord,
  ArtifactVariant,
  ArtifactVersionRecord,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactHistories } from '#src/artifacts/repositories/artifacts/artifact-histories.ts';
import { ArtifactStatuses } from '#src/artifacts/repositories/artifacts/artifact-statuses.ts';
import { ArtifactVerdictDeliveries } from '#src/artifacts/repositories/artifacts/artifact-verdict-deliveries.ts';
import { ArtifactRecording } from '#src/artifacts/repositories/artifacts/artifact-recording.ts';
import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleArtifactsPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** One `agent.artifact` message as the repository records it, with the principal that reported it. */
export interface ArtifactVersionInput {
  principalId: string;
  versionId: string;
  artifactId: string;
  sessionId: string;
  agentId: string | null;
  questionId: string | null;
  title: string;
  kind: ArtifactKind;
  links: ArtifactLinks | null;
  version: number;
  widths: ArtifactWidth[];
  variants: ArtifactVariant[];
  addresses: string[];
}

/**
 * How recording a version ended. `recorded` and `duplicate` carry the artifact as it now stands; `duplicate` means this envelope was recorded before and nothing changed. `conflict` means the envelope id, or the artifact's version number, is held by a different message. `foreignArtifact` means another principal owns the artifact id. `unknownQuestion` means `questionId` names no question. Unless a version is recorded, no artifact is kept: a call that created one rolls it back.
 */
export type RecordVersionResult =
  | {
      outcome: 'recorded' | 'duplicate';
      artifact: ArtifactRecord;
      version: ArtifactVersionRecord;
    }
  | { outcome: 'conflict' }
  | { outcome: 'foreignArtifact' }
  | { outcome: 'unknownQuestion' };

/** How settling a pending version ended. `alreadySettled` carries the version as it stands, whichever way it was settled. */
export type SettleVersionResult =
  | { outcome: 'settled'; version: ArtifactVersionRecord }
  | { outcome: 'alreadySettled'; version: ArtifactVersionRecord }
  | { outcome: 'notFound' };

export interface Artifacts {
  /** Records a version, creating its artifact on the first one. The artifact's `latestVersion`, title, kind and links follow the highest version recorded, and an older version never lowers them. Recording the same envelope again is a `duplicate`. */
  recordVersion(props: ArtifactVersionInput): Promise<RecordVersionResult>;
  /** The artifact with this id, whoever reported it, or null. */
  find(props: { artifactId: string }): Promise<ArtifactRecord | null>;
  /** The artifact with this id when `principalId` reported it, or null. */
  findForPrincipal(props: {
    principalId: string;
    artifactId: string;
  }): Promise<ArtifactRecord | null>;
  /** The version recorded under this envelope id with the artifact it belongs to, or null. */
  findVersion(props: { versionId: string }): Promise<{
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  } | null>;
  /** The artifact's highest version, or null when it has none. */
  latest(props: { artifactId: string }): Promise<ArtifactVersionRecord | null>;
  /** The artifact's versions, oldest first. */
  versions(props: { artifactId: string }): Promise<ArtifactVersionRecord[]>;
  /** Accepts a pending version. */
  markAccepted(props: { versionId: string }): Promise<SettleVersionResult>;
  /** Rejects a pending version with the problems found. */
  markRejected(props: {
    versionId: string;
    problems: ArtifactProblem[];
  }): Promise<SettleVersionResult>;
  /** Records that the verdict on a settled version reached whatever waits on the artifact. Answers true when this call recorded it, false when the version is pending, is not found, or was recorded before. */
  markVerdictDelivered(props: { versionId: string }): Promise<boolean>;
  /** The settled versions whose verdict has not reached whatever waits on the artifact, oldest first and at most `limit`, each with its artifact. It changes nothing. */
  undeliveredVerdicts(props: { limit: number }): Promise<
    {
      artifact: ArtifactRecord;
      version: ArtifactVersionRecord;
    }[]
  >;
  /** The verdicts on the principal's settled versions that have not been delivered, oldest first and at most `limit`. It changes nothing, so a verdict not acknowledged comes back on the next call. */
  undeliveredStatuses(props: {
    principalId: string;
    limit: number;
  }): Promise<ArtifactStatusRecord[]>;
  /** The keys of every verdict on the principal's settled versions that has not been delivered, with no limit, so a verdict can be found by the envelope id made from its key. It changes nothing. */
  undeliveredStatusKeys(props: {
    principalId: string;
  }): Promise<ArtifactStatusKey[]>;
  /** Marks the verdicts on the principal's settled versions among `versionIds` as delivered, and answers the ids it marked. A version that is not the principal's, is pending, or was delivered already is left out. */
  markStatusesDelivered(props: {
    principalId: string;
    versionIds: string[];
  }): Promise<string[]>;
  /** The artifacts made for a question, oldest first. */
  forQuestion(props: { questionId: string }): Promise<ArtifactRecord[]>;
  /** The artifacts made for any of the questions, each with its versions, oldest first. */
  historiesForQuestions(props: {
    questionIds: string[];
  }): Promise<ArtifactHistory[]>;
  /** Links the principal's artifacts among `artifactIds` to the question, leaving any already linked to another question as it is. Answers the ids of the artifacts that are linked to this question afterwards, so a caller can tell when another question took one first. */
  linkQuestion(props: {
    principalId: string;
    artifactIds: string[];
    questionId: string;
  }): Promise<string[]>;
}

export class DrizzleArtifacts implements Artifacts {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactsPropsSchema>) {
    this.database = drizzleArtifactsPropsSchema.parse(props).database;
  }

  async recordVersion(
    props: ArtifactVersionInput,
  ): Promise<RecordVersionResult> {
    return ArtifactRecording.record({
      database: this.database,
      input: props,
    });
  }

  async find(props: { artifactId: string }): Promise<ArtifactRecord | null> {
    const [row] = await this.database.orm
      .select()
      .from(artifactTable)
      .where(eq(artifactTable.id, props.artifactId));
    return row === undefined ? null : ArtifactRows.artifact(row);
  }

  async findForPrincipal(props: {
    principalId: string;
    artifactId: string;
  }): Promise<ArtifactRecord | null> {
    const [row] = await this.database.orm
      .select()
      .from(artifactTable)
      .where(
        and(
          eq(artifactTable.id, props.artifactId),
          eq(artifactTable.serviceProfileId, props.principalId),
        ),
      );
    return row === undefined ? null : ArtifactRows.artifact(row);
  }

  async findVersion(props: { versionId: string }): Promise<{
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  } | null> {
    const [row] = await this.database.orm
      .select({ artifact: artifactTable, version: artifactVersionTable })
      .from(artifactVersionTable)
      .innerJoin(
        artifactTable,
        eq(artifactTable.id, artifactVersionTable.artifactId),
      )
      .where(eq(artifactVersionTable.id, props.versionId));
    return row === undefined
      ? null
      : {
          artifact: ArtifactRows.artifact(row.artifact),
          version: ArtifactRows.version(row.version),
        };
  }

  async latest(props: {
    artifactId: string;
  }): Promise<ArtifactVersionRecord | null> {
    const [row] = await this.database.orm
      .select()
      .from(artifactVersionTable)
      .where(eq(artifactVersionTable.artifactId, props.artifactId))
      .orderBy(desc(artifactVersionTable.version))
      .limit(1);
    return row === undefined ? null : ArtifactRows.version(row);
  }

  async versions(props: {
    artifactId: string;
  }): Promise<ArtifactVersionRecord[]> {
    const rows = await this.database.orm
      .select()
      .from(artifactVersionTable)
      .where(eq(artifactVersionTable.artifactId, props.artifactId))
      .orderBy(asc(artifactVersionTable.version));
    return rows.map((row) => ArtifactRows.version(row));
  }

  async markAccepted(props: {
    versionId: string;
  }): Promise<SettleVersionResult> {
    return this.settle({
      versionId: props.versionId,
      set: { status: 'accepted', problems: null },
    });
  }

  async markRejected(props: {
    versionId: string;
    problems: ArtifactProblem[];
  }): Promise<SettleVersionResult> {
    return this.settle({
      versionId: props.versionId,
      set: { status: 'rejected', problems: props.problems },
    });
  }

  async markVerdictDelivered(props: { versionId: string }): Promise<boolean> {
    return ArtifactVerdictDeliveries.markDelivered({
      executor: this.database.orm,
      ...props,
    });
  }

  async undeliveredVerdicts(props: { limit: number }): Promise<
    {
      artifact: ArtifactRecord;
      version: ArtifactVersionRecord;
    }[]
  > {
    return ArtifactVerdictDeliveries.undelivered({
      executor: this.database.orm,
      ...props,
    });
  }

  async undeliveredStatuses(props: {
    principalId: string;
    limit: number;
  }): Promise<ArtifactStatusRecord[]> {
    return ArtifactStatuses.undelivered({
      executor: this.database.orm,
      ...props,
    });
  }

  async undeliveredStatusKeys(props: {
    principalId: string;
  }): Promise<ArtifactStatusKey[]> {
    return ArtifactStatuses.undeliveredKeys({
      executor: this.database.orm,
      ...props,
    });
  }

  async markStatusesDelivered(props: {
    principalId: string;
    versionIds: string[];
  }): Promise<string[]> {
    return ArtifactStatuses.markDelivered({
      executor: this.database.orm,
      ...props,
    });
  }

  async forQuestion(props: { questionId: string }): Promise<ArtifactRecord[]> {
    const rows = await this.database.orm
      .select()
      .from(artifactTable)
      .where(eq(artifactTable.questionId, props.questionId))
      .orderBy(asc(artifactTable.createdAt), asc(artifactTable.id));
    return rows.map((row) => ArtifactRows.artifact(row));
  }

  async historiesForQuestions(props: {
    questionIds: string[];
  }): Promise<ArtifactHistory[]> {
    return ArtifactHistories.forQuestions({
      executor: this.database.orm,
      questionIds: props.questionIds,
    });
  }

  async linkQuestion(props: {
    principalId: string;
    artifactIds: string[];
    questionId: string;
  }): Promise<string[]> {
    if (props.artifactIds.length === 0) {
      return [];
    }
    const linked = await this.database.orm
      .update(artifactTable)
      .set({ questionId: props.questionId })
      .where(
        and(
          inArray(artifactTable.id, props.artifactIds),
          eq(artifactTable.serviceProfileId, props.principalId),
          or(
            isNull(artifactTable.questionId),
            eq(artifactTable.questionId, props.questionId),
          ),
        ),
      )
      .returning({ id: artifactTable.id });
    return linked.map(({ id }) => id);
  }

  private async settle(props: {
    versionId: string;
    set: Pick<typeof artifactVersionTable.$inferInsert, 'status' | 'problems'>;
  }): Promise<SettleVersionResult> {
    const [updated] = await this.database.orm
      .update(artifactVersionTable)
      .set(props.set)
      .where(
        and(
          eq(artifactVersionTable.id, props.versionId),
          eq(artifactVersionTable.status, 'pending'),
        ),
      )
      .returning();
    if (updated !== undefined) {
      return { outcome: 'settled', version: ArtifactRows.version(updated) };
    }
    const [existing] = await this.database.orm
      .select()
      .from(artifactVersionTable)
      .where(eq(artifactVersionTable.id, props.versionId));
    return existing === undefined
      ? { outcome: 'notFound' }
      : { outcome: 'alreadySettled', version: ArtifactRows.version(existing) };
  }
}
