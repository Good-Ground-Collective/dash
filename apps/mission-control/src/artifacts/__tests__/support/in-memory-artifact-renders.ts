import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  ArtifactRenderRecord,
  ArtifactRenderTarget,
} from '#src/artifacts/contracts/artifact-records.ts';
import type {
  ArtifactRenders,
  EndRenderResult,
  QueueRenderResult,
} from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import { drawnKinds } from '#src/artifacts/repositories/artifact-renders/artifact-render-settlements.ts';
import type { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';

interface StoredRender {
  record: ArtifactRenderRecord;
  claimedAt: Date | null;
  createdAt: Date;
}

const inMemoryArtifactRendersPropsSchema = z.object({
  artifacts:
    z.custom<
      Pick<
        InMemoryArtifacts,
        'hasVersion' | 'readRendersFrom' | 'pendingVersions'
      >
    >(),
});

/** Renders held in memory, with the same rules as the Postgres repository. A render can only be queued for a version the given artifacts hold, and those artifacts read their histories' renders from here. */
export class InMemoryArtifactRenders implements ArtifactRenders {
  private readonly artifacts: Pick<
    InMemoryArtifacts,
    'hasVersion' | 'pendingVersions'
  >;
  private readonly stored: StoredRender[] = [];

  constructor(props: z.input<typeof inMemoryArtifactRendersPropsSchema>) {
    this.artifacts = inMemoryArtifactRendersPropsSchema.parse(props).artifacts;
    props.artifacts.readRendersFrom(this);
  }

  async queue(props: ArtifactRenderTarget): Promise<QueueRenderResult> {
    return this.insert(props, {});
  }

  async recordRendered(
    props: ArtifactRenderTarget & {
      overflowPx: number;
      thumbnailSha256: string | null;
    },
  ): Promise<QueueRenderResult> {
    return this.insert(props, {
      status: 'ok',
      overflowPx: props.overflowPx,
      thumbnailSha256: props.thumbnailSha256,
    });
  }

  async claim(props: {
    claimedAt: Date;
    staleBefore: Date;
    maxAttempts: number;
  }): Promise<ArtifactRenderRecord | null> {
    const next = this.stored.find(
      (render) =>
        render.record.status === 'pending' &&
        (render.claimedAt === null ||
          (render.claimedAt < props.staleBefore &&
            render.record.attempts < props.maxAttempts)),
    );
    if (next === undefined) {
      return null;
    }
    next.claimedAt = props.claimedAt;
    next.record = {
      ...next.record,
      attempts: next.record.attempts + 1,
      claimId: randomUUID(),
    };
    return next.record;
  }

  async findByClaim(props: {
    claimId: string;
  }): Promise<ArtifactRenderRecord | null> {
    return (
      this.stored.find(({ record }) => record.claimId === props.claimId)
        ?.record ?? null
    );
  }

  async release(props: {
    claimId: string;
  }): Promise<ArtifactRenderRecord | null> {
    const render = this.stored.find(
      ({ record }) => record.claimId === props.claimId,
    );
    if (render === undefined || render.record.status !== 'pending') {
      return null;
    }
    render.claimedAt = null;
    render.record = { ...render.record, claimId: null };
    return render.record;
  }

  async failExhausted(props: {
    staleBefore: Date;
    maxAttempts: number;
    failure: string;
  }): Promise<ArtifactRenderRecord[]> {
    const exhausted = this.stored.filter(
      (render) =>
        render.record.status === 'pending' &&
        render.claimedAt !== null &&
        render.claimedAt < props.staleBefore &&
        render.record.attempts >= props.maxAttempts,
    );
    for (const render of exhausted) {
      render.record = {
        ...render.record,
        status: 'failed',
        failure: props.failure,
      };
    }
    return exhausted.map(({ record }) => record);
  }

  async failUnclaimed(props: {
    createdBefore: Date;
    failure: string;
  }): Promise<ArtifactRenderRecord[]> {
    const unclaimed = this.stored.filter(
      (render) =>
        render.record.status === 'pending' &&
        render.claimedAt === null &&
        render.createdAt < props.createdBefore,
    );
    for (const render of unclaimed) {
      render.record = {
        ...render.record,
        status: 'failed',
        failure: props.failure,
      };
    }
    return unclaimed.map(({ record }) => record);
  }

  async complete(
    props: ArtifactRenderTarget & {
      overflowPx: number;
      thumbnailSha256: string | null;
      claimId?: string;
    },
  ): Promise<EndRenderResult> {
    return this.end(props, {
      status: 'ok',
      overflowPx: props.overflowPx,
      thumbnailSha256: props.thumbnailSha256,
    });
  }

  async fail(
    props: ArtifactRenderTarget & { failure: string; claimId?: string },
  ): Promise<EndRenderResult> {
    return this.end(props, { status: 'failed', failure: props.failure });
  }

  async forVersion(props: {
    versionId: string;
  }): Promise<ArtifactRenderRecord[]> {
    return this.stored
      .map((render) => render.record)
      .filter((record) => record.versionId === props.versionId)
      .sort(
        (left, right) =>
          left.variantKey.localeCompare(right.variantKey, 'en') ||
          left.width.localeCompare(right.width, 'en'),
      );
  }

  async versionsWithEndedRenders(props: { limit: number }): Promise<string[]> {
    return this.artifacts
      .pendingVersions()
      .filter(({ id, kind }) => {
        const renders = this.stored.filter(
          ({ record }) => record.versionId === id,
        );
        return (
          drawnKinds.some((drawn) => drawn === kind) &&
          renders.length > 0 &&
          renders.every(({ record }) => record.status !== 'pending')
        );
      })
      .slice(0, props.limit)
      .map(({ id }) => id);
  }

  private insert(
    target: ArtifactRenderTarget,
    set: Partial<ArtifactRenderRecord>,
  ): QueueRenderResult {
    if (!this.artifacts.hasVersion(target.versionId)) {
      return { outcome: 'versionNotFound' };
    }
    const existing = this.matching(target);
    if (existing !== undefined) {
      return { outcome: 'exists', render: existing.record };
    }
    const record: ArtifactRenderRecord = {
      id: randomUUID(),
      versionId: target.versionId,
      variantKey: target.variantKey,
      width: target.width,
      status: 'pending',
      overflowPx: null,
      failure: null,
      thumbnailSha256: null,
      attempts: 0,
      claimId: null,
      ...set,
    };
    this.stored.push({ record, claimedAt: null, createdAt: new Date() });
    return { outcome: 'queued', render: record };
  }

  private matching(target: ArtifactRenderTarget): StoredRender | undefined {
    return this.stored.find(
      (render) =>
        render.record.versionId === target.versionId &&
        render.record.variantKey === target.variantKey &&
        render.record.width === target.width,
    );
  }

  private end(
    target: ArtifactRenderTarget & { claimId?: string },
    set: Partial<ArtifactRenderRecord>,
  ): EndRenderResult {
    const render = this.matching(target);
    if (
      render === undefined ||
      (target.claimId !== undefined && render.record.claimId !== target.claimId)
    ) {
      return { outcome: 'notFound' };
    }
    if (render.record.status !== 'pending') {
      return { outcome: 'alreadySettled', render: render.record };
    }
    render.record = { ...render.record, ...set };
    return { outcome: 'ended', render: render.record };
  }
}
