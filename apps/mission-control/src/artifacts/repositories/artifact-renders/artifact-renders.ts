import { and, asc, eq, isNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';

import type {
  ArtifactRenderRecord,
  ArtifactRenderTarget,
} from '#src/artifacts/contracts/artifact-records.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleArtifactRendersPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** How queueing a render ended. `exists` carries the render already queued or finished, unchanged. */
export type QueueRenderResult =
  | { outcome: 'queued' | 'exists'; render: ArtifactRenderRecord }
  | { outcome: 'versionNotFound' };

/** How ending a render ended. `alreadySettled` carries the render as it stands, whichever way it ended. */
export type EndRenderResult =
  | { outcome: 'ended'; render: ArtifactRenderRecord }
  | { outcome: 'alreadySettled'; render: ArtifactRenderRecord }
  | { outcome: 'notFound' };

export interface ArtifactRenders {
  /** Queues a render of the variant at the width for the version. A render already queued or finished is left as it is. */
  queue(props: ArtifactRenderTarget): Promise<QueueRenderResult>;
  /** Takes the oldest pending render nobody holds, or whose claim began before `staleBefore`, marks it claimed at `claimedAt`, and answers it, or answers null when none is waiting. */
  claim(props: {
    claimedAt: Date;
    staleBefore: Date;
  }): Promise<ArtifactRenderRecord | null>;
  /** Ends a pending render as `ok` with what the renderer measured. */
  complete(
    props: ArtifactRenderTarget & {
      overflowPx: number;
      thumbnailSha256: string | null;
    },
  ): Promise<EndRenderResult>;
  /** Ends a pending render as `failed`. */
  fail(
    props: ArtifactRenderTarget & { failure: string },
  ): Promise<EndRenderResult>;
  /** The version's renders, by variant key and then width. */
  forVersion(props: { versionId: string }): Promise<ArtifactRenderRecord[]>;
}

export class DrizzleArtifactRenders implements ArtifactRenders {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactRendersPropsSchema>) {
    this.database = drizzleArtifactRendersPropsSchema.parse(props).database;
  }

  async queue(props: ArtifactRenderTarget): Promise<QueueRenderResult> {
    return this.database.orm.transaction(async (transaction) => {
      const versions = await transaction
        .select({ id: artifactVersionTable.id })
        .from(artifactVersionTable)
        .where(eq(artifactVersionTable.id, props.versionId));
      if (versions.length === 0) {
        return { outcome: 'versionNotFound' } as const;
      }
      const inserted = await transaction
        .insert(artifactRenderTable)
        .values(props)
        .onConflictDoNothing()
        .returning();
      const created = inserted[0];
      if (created !== undefined) {
        return {
          outcome: 'queued',
          render: DrizzleArtifactRenders.record(created),
        } as const;
      }
      const [existing] = await transaction
        .select()
        .from(artifactRenderTable)
        .where(DrizzleArtifactRenders.target(props));
      if (existing === undefined) {
        return { outcome: 'versionNotFound' } as const;
      }
      return {
        outcome: 'exists',
        render: DrizzleArtifactRenders.record(existing),
      } as const;
    });
  }

  async claim(props: {
    claimedAt: Date;
    staleBefore: Date;
  }): Promise<ArtifactRenderRecord | null> {
    return this.database.orm.transaction(async (transaction) => {
      const [next] = await transaction
        .select({ id: artifactRenderTable.id })
        .from(artifactRenderTable)
        .where(
          and(
            eq(artifactRenderTable.status, 'pending'),
            or(
              isNull(artifactRenderTable.claimedAt),
              lt(artifactRenderTable.claimedAt, props.staleBefore),
            ),
          ),
        )
        .orderBy(
          asc(artifactRenderTable.createdAt),
          asc(artifactRenderTable.id),
        )
        .limit(1)
        .for('update', { skipLocked: true });
      if (next === undefined) {
        return null;
      }
      const [claimed] = await transaction
        .update(artifactRenderTable)
        .set({ claimedAt: props.claimedAt })
        .where(eq(artifactRenderTable.id, next.id))
        .returning();
      return claimed === undefined
        ? null
        : DrizzleArtifactRenders.record(claimed);
    });
  }

  async complete(
    props: ArtifactRenderTarget & {
      overflowPx: number;
      thumbnailSha256: string | null;
    },
  ): Promise<EndRenderResult> {
    return this.end({
      target: props,
      set: {
        status: 'ok',
        overflowPx: props.overflowPx,
        thumbnailSha256: props.thumbnailSha256,
      },
    });
  }

  async fail(
    props: ArtifactRenderTarget & { failure: string },
  ): Promise<EndRenderResult> {
    return this.end({
      target: props,
      set: { status: 'failed', failure: props.failure },
    });
  }

  async forVersion(props: {
    versionId: string;
  }): Promise<ArtifactRenderRecord[]> {
    const rows = await this.database.orm
      .select()
      .from(artifactRenderTable)
      .where(eq(artifactRenderTable.versionId, props.versionId))
      .orderBy(
        asc(artifactRenderTable.variantKey),
        asc(artifactRenderTable.width),
      );
    return rows.map((row) => DrizzleArtifactRenders.record(row));
  }

  private async end(props: {
    target: ArtifactRenderTarget;
    set: Partial<typeof artifactRenderTable.$inferInsert>;
  }): Promise<EndRenderResult> {
    const [ended] = await this.database.orm
      .update(artifactRenderTable)
      .set(props.set)
      .where(
        and(
          DrizzleArtifactRenders.target(props.target),
          eq(artifactRenderTable.status, 'pending'),
        ),
      )
      .returning();
    if (ended !== undefined) {
      return { outcome: 'ended', render: DrizzleArtifactRenders.record(ended) };
    }
    const [existing] = await this.database.orm
      .select()
      .from(artifactRenderTable)
      .where(DrizzleArtifactRenders.target(props.target));
    return existing === undefined
      ? { outcome: 'notFound' }
      : {
          outcome: 'alreadySettled',
          render: DrizzleArtifactRenders.record(existing),
        };
  }

  private static target(props: ArtifactRenderTarget) {
    return and(
      eq(artifactRenderTable.versionId, props.versionId),
      eq(artifactRenderTable.variantKey, props.variantKey),
      eq(artifactRenderTable.width, props.width),
    );
  }

  private static record(
    row: typeof artifactRenderTable.$inferSelect,
  ): ArtifactRenderRecord {
    return {
      versionId: row.versionId,
      variantKey: row.variantKey,
      width: row.width,
      status: row.status,
      overflowPx: row.overflowPx,
      failure: row.failure,
      thumbnailSha256: row.thumbnailSha256,
    };
  }
}
