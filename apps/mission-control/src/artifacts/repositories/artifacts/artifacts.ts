import { and, asc, desc, eq, lt, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  ArtifactKind,
  ArtifactLinks,
  ArtifactProblem,
  ArtifactRecord,
  ArtifactVariant,
  ArtifactVersionRecord,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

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
 * How recording a version ended. `recorded` and `duplicate` carry the artifact as it now stands; `duplicate` means this envelope was recorded before and nothing changed. `conflict` means the envelope id, or the artifact's version number, is held by a different message. `foreignArtifact` means another principal owns the artifact id.
 */
export type RecordVersionResult =
  | {
      outcome: 'recorded' | 'duplicate';
      artifact: ArtifactRecord;
      version: ArtifactVersionRecord;
    }
  | { outcome: 'conflict' }
  | { outcome: 'foreignArtifact' };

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
  /** The artifacts made for a question, oldest first. */
  forQuestion(props: { questionId: string }): Promise<ArtifactRecord[]>;
}

export class DrizzleArtifacts implements Artifacts {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactsPropsSchema>) {
    this.database = drizzleArtifactsPropsSchema.parse(props).database;
  }

  async recordVersion(
    props: ArtifactVersionInput,
  ): Promise<RecordVersionResult> {
    return this.database.orm.transaction(async (transaction) => {
      const [sameEnvelope] = await transaction
        .select()
        .from(artifactVersionTable)
        .where(eq(artifactVersionTable.id, props.versionId));
      if (sameEnvelope !== undefined) {
        return DrizzleArtifacts.duplicate({
          props,
          recorded: sameEnvelope,
          executor: transaction,
        });
      }

      const claimed = await DrizzleArtifacts.claimArtifact(transaction, props);
      if (claimed === null) {
        return { outcome: 'foreignArtifact' } as const;
      }
      const [versionRow] = await transaction
        .insert(artifactVersionTable)
        .values({
          id: props.versionId,
          artifactId: props.artifactId,
          version: props.version,
          widths: props.widths,
          variants: props.variants,
          addresses: props.addresses,
        })
        .onConflictDoNothing()
        .returning();
      if (versionRow === undefined) {
        const [racing] = await transaction
          .select()
          .from(artifactVersionTable)
          .where(eq(artifactVersionTable.id, props.versionId));
        return racing === undefined
          ? ({ outcome: 'conflict' } as const)
          : DrizzleArtifacts.duplicate({
              props,
              recorded: racing,
              executor: transaction,
            });
      }
      const artifact = await DrizzleArtifacts.moveToVersion(transaction, props);
      return {
        outcome: 'recorded',
        artifact: ArtifactRows.artifact(artifact ?? claimed),
        version: ArtifactRows.version(versionRow),
      } as const;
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

  async forQuestion(props: { questionId: string }): Promise<ArtifactRecord[]> {
    const rows = await this.database.orm
      .select()
      .from(artifactTable)
      .where(eq(artifactTable.questionId, props.questionId))
      .orderBy(asc(artifactTable.createdAt), asc(artifactTable.id));
    return rows.map((row) => ArtifactRows.artifact(row));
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

  private static async claimArtifact(
    executor: DatabaseExecutor,
    props: ArtifactVersionInput,
  ): Promise<typeof artifactTable.$inferSelect | null> {
    await executor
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
      .onConflictDoNothing();
    const [row] = await executor
      .select()
      .from(artifactTable)
      .where(eq(artifactTable.id, props.artifactId));
    return row?.serviceProfileId === props.principalId ? row : null;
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
