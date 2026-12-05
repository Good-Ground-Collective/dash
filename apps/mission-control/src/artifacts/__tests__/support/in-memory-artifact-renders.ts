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
import type { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';

interface StoredRender {
  record: ArtifactRenderRecord;
  claimedAt: Date | null;
}

const inMemoryArtifactRendersPropsSchema = z.object({
  artifacts: z.custom<Pick<InMemoryArtifacts, 'hasVersion'>>(),
});

/** Renders held in memory, with the same rules as the Postgres repository. A render can only be queued for a version the given artifacts hold. */
export class InMemoryArtifactRenders implements ArtifactRenders {
  private readonly artifacts: Pick<InMemoryArtifacts, 'hasVersion'>;
  private readonly stored: StoredRender[] = [];

  constructor(props: z.input<typeof inMemoryArtifactRendersPropsSchema>) {
    this.artifacts = inMemoryArtifactRendersPropsSchema.parse(props).artifacts;
  }

  async queue(props: ArtifactRenderTarget): Promise<QueueRenderResult> {
    if (!this.artifacts.hasVersion(props.versionId)) {
      return { outcome: 'versionNotFound' };
    }
    const existing = this.find(props);
    if (existing !== undefined) {
      return { outcome: 'exists', render: existing.record };
    }
    const record: ArtifactRenderRecord = {
      versionId: props.versionId,
      variantKey: props.variantKey,
      width: props.width,
      status: 'pending',
      overflowPx: null,
      failure: null,
      thumbnailSha256: null,
    };
    this.stored.push({ record, claimedAt: null });
    return { outcome: 'queued', render: record };
  }

  async claim(props: {
    claimedAt: Date;
    staleBefore: Date;
  }): Promise<ArtifactRenderRecord | null> {
    const next = this.stored.find(
      (render) =>
        render.record.status === 'pending' &&
        (render.claimedAt === null || render.claimedAt < props.staleBefore),
    );
    if (next === undefined) {
      return null;
    }
    next.claimedAt = props.claimedAt;
    return next.record;
  }

  async complete(
    props: ArtifactRenderTarget & {
      overflowPx: number;
      thumbnailSha256: string | null;
    },
  ): Promise<EndRenderResult> {
    return this.end(props, {
      status: 'ok',
      overflowPx: props.overflowPx,
      thumbnailSha256: props.thumbnailSha256,
    });
  }

  async fail(
    props: ArtifactRenderTarget & { failure: string },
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

  private find(target: ArtifactRenderTarget): StoredRender | undefined {
    return this.stored.find(
      (render) =>
        render.record.versionId === target.versionId &&
        render.record.variantKey === target.variantKey &&
        render.record.width === target.width,
    );
  }

  private end(
    target: ArtifactRenderTarget,
    set: Partial<ArtifactRenderRecord>,
  ): EndRenderResult {
    const render = this.find(target);
    if (render === undefined) {
      return { outcome: 'notFound' };
    }
    if (render.record.status !== 'pending') {
      return { outcome: 'alreadySettled', render: render.record };
    }
    render.record = { ...render.record, ...set };
    return { outcome: 'ended', render: render.record };
  }
}
