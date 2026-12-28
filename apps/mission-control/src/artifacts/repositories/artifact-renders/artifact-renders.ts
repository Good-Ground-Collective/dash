import { randomUUID } from 'node:crypto';

import { and, asc, eq, gte, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  ArtifactRenderRecord,
  ArtifactRenderTarget,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactRenderEndings } from '#src/artifacts/repositories/artifact-renders/artifact-render-endings.ts';
import { ArtifactRenderSettlements } from '#src/artifacts/repositories/artifact-renders/artifact-render-settlements.ts';
import { ArtifactRenderRows } from '#src/artifacts/repositories/artifact-renders/artifact-render-rows.ts';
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

/** How ending a render ended. `alreadySettled` carries the render as it stands, whichever way it ended. `notFound` is also the answer when a claim id was given and no render holds that claim. */
export type EndRenderResult =
  | { outcome: 'ended'; render: ArtifactRenderRecord }
  | { outcome: 'alreadySettled'; render: ArtifactRenderRecord }
  | { outcome: 'notFound' };

export interface ArtifactRenders {
  /** Queues a render of the variant at the width for the version. A render already queued or finished is left as it is. */
  queue(
    props: ArtifactRenderTarget & { workspaceId: string },
  ): Promise<QueueRenderResult>;
  /** Records a render that finished without a renderer, as `ok` with what was measured. A render already queued or finished is left as it is. */
  recordRendered(
    props: ArtifactRenderTarget & {
      workspaceId: string;
      overflowPx: number;
      thumbnailSha256: string | null;
    },
  ): Promise<QueueRenderResult>;
  /** Takes the oldest pending render nobody holds, or whose claim began before `staleBefore` and that has been claimed fewer than `maxAttempts` times, marks it claimed at `claimedAt` under a new claim id, counts the attempt, and answers it, or answers null when none is waiting. The queue is a system reader that reads across workspaces, since one renderer draws for every workspace. */
  claim(props: {
    claimedAt: Date;
    staleBefore: Date;
    maxAttempts: number;
  }): Promise<ArtifactRenderRecord | null>;
  /** The render holding this claim, or null when the claim is unknown or has been replaced by a later one. */
  findByClaim(props: { claimId: string }): Promise<ArtifactRenderRecord | null>;
  /** Lets go of a pending render's claim, if it is still this one, so it can be claimed again at once. Answers the render, or null when it is not pending or another claim holds it. */
  release(props: { claimId: string }): Promise<ArtifactRenderRecord | null>;
  /** Fails, with `failure`, the pending renders whose claim began before `staleBefore` and that were claimed `maxAttempts` times, which no claim will take again. Answers the renders it failed. */
  failExhausted(props: {
    staleBefore: Date;
    maxAttempts: number;
    failure: string;
  }): Promise<ArtifactRenderRecord[]>;
  /** Fails, with `failure`, the pending renders that nobody holds and that were queued before `createdBefore`, which no renderer has come for. Answers the renders it failed. */
  failUnclaimed(props: {
    createdBefore: Date;
    failure: string;
  }): Promise<ArtifactRenderRecord[]>;
  /** Ends a pending render as `ok` with what the renderer measured. Given a `claimId`, it ends the render only while that claim is the current one. */
  complete(
    props: ArtifactRenderTarget & {
      overflowPx: number;
      thumbnailSha256: string | null;
      claimId?: string;
    },
  ): Promise<EndRenderResult>;
  /** Ends a pending render as `failed`. Given a `claimId`, it ends the render only while that claim is the current one. */
  fail(
    props: ArtifactRenderTarget & { failure: string; claimId?: string },
  ): Promise<EndRenderResult>;
  /** The version's renders, by variant key and then width. */
  forVersion(props: { versionId: string }): Promise<ArtifactRenderRecord[]>;
  /** The ids of the pending HTML, Markdown and Mermaid versions that have renders, none of them pending, oldest first and at most `limit`: the versions whose renders have all ended but that no verdict has settled. It changes nothing. */
  versionsWithEndedRenders(props: { limit: number }): Promise<string[]>;
}

export class DrizzleArtifactRenders implements ArtifactRenders {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactRendersPropsSchema>) {
    this.database = drizzleArtifactRendersPropsSchema.parse(props).database;
  }

  async queue(
    props: ArtifactRenderTarget & { workspaceId: string },
  ): Promise<QueueRenderResult> {
    const { workspaceId, ...values } = props;
    return this.insert({ workspaceId, values });
  }

  async recordRendered(
    props: ArtifactRenderTarget & {
      workspaceId: string;
      overflowPx: number;
      thumbnailSha256: string | null;
    },
  ): Promise<QueueRenderResult> {
    const { workspaceId, ...values } = props;
    return this.insert({ workspaceId, values: { ...values, status: 'ok' } });
  }

  async claim(props: {
    claimedAt: Date;
    staleBefore: Date;
    maxAttempts: number;
  }): Promise<ArtifactRenderRecord | null> {
    return this.database.system.transaction(async (transaction) => {
      const [next] = await transaction
        .select({ id: artifactRenderTable.id })
        .from(artifactRenderTable)
        .where(
          and(
            eq(artifactRenderTable.status, 'pending'),
            or(
              isNull(artifactRenderTable.claimedAt),
              and(
                lt(artifactRenderTable.claimedAt, props.staleBefore),
                lt(artifactRenderTable.attempts, props.maxAttempts),
              ),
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
        .set({
          claimedAt: props.claimedAt,
          claimId: randomUUID(),
          attempts: sql`${artifactRenderTable.attempts} + 1`,
        })
        .where(eq(artifactRenderTable.id, next.id))
        .returning();
      return claimed === undefined ? null : ArtifactRenderRows.record(claimed);
    });
  }

  async findByClaim(props: {
    claimId: string;
  }): Promise<ArtifactRenderRecord | null> {
    const [row] = await this.database.system
      .select()
      .from(artifactRenderTable)
      .where(eq(artifactRenderTable.claimId, props.claimId));
    return row === undefined ? null : ArtifactRenderRows.record(row);
  }

  async release(props: {
    claimId: string;
  }): Promise<ArtifactRenderRecord | null> {
    const [released] = await this.database.system
      .update(artifactRenderTable)
      .set({ claimedAt: null, claimId: null })
      .where(
        and(
          eq(artifactRenderTable.claimId, props.claimId),
          eq(artifactRenderTable.status, 'pending'),
        ),
      )
      .returning();
    return released === undefined ? null : ArtifactRenderRows.record(released);
  }

  async failExhausted(props: {
    staleBefore: Date;
    maxAttempts: number;
    failure: string;
  }): Promise<ArtifactRenderRecord[]> {
    const failed = await this.database.system
      .update(artifactRenderTable)
      .set({ status: 'failed', failure: props.failure })
      .where(
        and(
          eq(artifactRenderTable.status, 'pending'),
          lt(artifactRenderTable.claimedAt, props.staleBefore),
          gte(artifactRenderTable.attempts, props.maxAttempts),
        ),
      )
      .returning();
    return failed.map((row) => ArtifactRenderRows.record(row));
  }

  async failUnclaimed(props: {
    createdBefore: Date;
    failure: string;
  }): Promise<ArtifactRenderRecord[]> {
    const failed = await this.database.system
      .update(artifactRenderTable)
      .set({ status: 'failed', failure: props.failure })
      .where(
        and(
          eq(artifactRenderTable.status, 'pending'),
          isNull(artifactRenderTable.claimedAt),
          lt(artifactRenderTable.createdAt, props.createdBefore),
        ),
      )
      .returning();
    return failed.map((row) => ArtifactRenderRows.record(row));
  }

  async complete(
    props: ArtifactRenderTarget & {
      overflowPx: number;
      thumbnailSha256: string | null;
      claimId?: string;
    },
  ): Promise<EndRenderResult> {
    return ArtifactRenderEndings.end({
      executor: this.database.system,
      target: props,
      claimId: props.claimId,
      set: {
        status: 'ok',
        overflowPx: props.overflowPx,
        thumbnailSha256: props.thumbnailSha256,
      },
    });
  }

  async fail(
    props: ArtifactRenderTarget & { failure: string; claimId?: string },
  ): Promise<EndRenderResult> {
    return ArtifactRenderEndings.end({
      executor: this.database.system,
      target: props,
      claimId: props.claimId,
      set: { status: 'failed', failure: props.failure },
    });
  }

  async forVersion(props: {
    versionId: string;
  }): Promise<ArtifactRenderRecord[]> {
    const rows = await this.database.system
      .select()
      .from(artifactRenderTable)
      .where(eq(artifactRenderTable.versionId, props.versionId))
      .orderBy(
        asc(artifactRenderTable.variantKey),
        asc(artifactRenderTable.width),
      );
    return rows.map((row) => ArtifactRenderRows.record(row));
  }

  async versionsWithEndedRenders(props: { limit: number }): Promise<string[]> {
    return ArtifactRenderSettlements.withEndedRenders({
      executor: this.database.system,
      ...props,
    });
  }

  private async insert(props: {
    workspaceId: string;
    values: typeof artifactRenderTable.$inferInsert;
  }): Promise<QueueRenderResult> {
    const { values } = props;
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const versions = await tx
        .select({ id: artifactVersionTable.id })
        .from(artifactVersionTable)
        .where(eq(artifactVersionTable.id, values.versionId));
      if (versions.length === 0) {
        return { outcome: 'versionNotFound' } as const;
      }
      const inserted = await tx
        .insert(artifactRenderTable)
        .values(values)
        .onConflictDoNothing()
        .returning();
      const created = inserted[0];
      if (created !== undefined) {
        return {
          outcome: 'queued',
          render: ArtifactRenderRows.record(created),
        } as const;
      }
      const [existing] = await tx
        .select()
        .from(artifactRenderTable)
        .where(
          ArtifactRenderEndings.target({ target: values, claimId: undefined }),
        );
      if (existing === undefined) {
        return { outcome: 'versionNotFound' } as const;
      }
      return {
        outcome: 'exists',
        render: ArtifactRenderRows.record(existing),
      } as const;
    });
  }
}
