import { z } from 'zod';

import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type { ArtifactRenderRecord } from '#src/artifacts/contracts/artifact-records.ts';
import { artifactRenderLimits } from '#src/artifacts/definitions/artifact-render-limits/artifact-render-limits.ts';
import type { ArtifactRenders } from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { ThumbnailStore } from '#src/artifacts/services/thumbnail-store/thumbnail-store.ts';
import type {
  RenderJob,
  RenderResult,
} from '#src/renderer/contracts/render-job.ts';
import {
  RenderNotFoundError,
  RenderThumbnailInvalidError,
} from '#src/renderer/errors.ts';
import type { ArtifactRenderJobs } from '#src/renderer/services/artifact-render-jobs/artifact-render-jobs.ts';
import type { ArtifactRenderSettling } from '#src/renderer/services/artifact-render-settling/artifact-render-settling.ts';

const pngSignature = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const undeliveredVerdictsPerSweep = 50;
const unsettledVersionsPerSweep = 50;

const storedArtifactRenderJobsPropsSchema = z.object({
  renders: z.custom<ArtifactRenders>(),
  artifacts: z.custom<Artifacts>(),
  store: z.custom<ObjectStore>(),
  thumbnails: z.custom<ThumbnailStore>(),
  settling: z.custom<ArtifactRenderSettling>(),
});

/** The render queue as the renderer sees it, over the renders, the versions they belong to and the object store the variants and thumbnails live in. */
export class StoredArtifactRenderJobs implements ArtifactRenderJobs {
  private readonly renders: ArtifactRenders;
  private readonly artifacts: Artifacts;
  private readonly store: ObjectStore;
  private readonly thumbnails: ThumbnailStore;
  private readonly settling: ArtifactRenderSettling;

  constructor(props: z.input<typeof storedArtifactRenderJobsPropsSchema>) {
    const parsed = storedArtifactRenderJobsPropsSchema.parse(props);
    this.renders = parsed.renders;
    this.artifacts = parsed.artifacts;
    this.store = parsed.store;
    this.thumbnails = parsed.thumbnails;
    this.settling = parsed.settling;
  }

  async claim(): Promise<RenderJob | null> {
    for (;;) {
      const now = Date.now();
      const render = await this.renders.claim({
        claimedAt: new Date(now),
        staleBefore: new Date(
          now - artifactRenderLimits.claimStaleAfterMilliseconds,
        ),
        maxAttempts: artifactRenderLimits.maxAttempts,
      });
      if (render === null) {
        return null;
      }

      const job = await this.jobFor(render);
      if (job !== null) {
        return job;
      }
      await this.renders.fail({
        versionId: render.versionId,
        variantKey: render.variantKey,
        width: render.width,
        failure: 'The content to draw is no longer stored.',
      });
      await this.settling.settle({ versionId: render.versionId });
    }
  }

  async report(props: { id: string; result: RenderResult }): Promise<void> {
    const render = await this.renders.findByClaim({ claimId: props.id });
    if (render === null) {
      throw new RenderNotFoundError();
    }

    if (render.status === 'pending') {
      await this.end({ render, claimId: props.id, result: props.result });
    }
    await this.settling.settle({ versionId: render.versionId });
  }

  async sweep(props: { now: Date }): Promise<number> {
    const failed = [
      ...(await this.renders.failExhausted({
        staleBefore: new Date(
          props.now.getTime() -
            artifactRenderLimits.claimStaleAfterMilliseconds,
        ),
        maxAttempts: artifactRenderLimits.maxAttempts,
        failure: 'The renderer did not finish it.',
      })),
      ...(await this.renders.failUnclaimed({
        createdBefore: new Date(
          props.now.getTime() -
            artifactRenderLimits.unclaimedFailsAfterMilliseconds,
        ),
        failure: 'No renderer took it in time.',
      })),
    ];

    const failures: unknown[] = [];
    const versionIds = new Set(failed.map(({ versionId }) => versionId));
    try {
      for (const versionId of await this.renders.versionsWithEndedRenders({
        limit: unsettledVersionsPerSweep,
      })) {
        versionIds.add(versionId);
      }
    } catch (error) {
      failures.push(error);
    }
    for (const versionId of versionIds) {
      try {
        await this.settling.settle({ versionId });
      } catch (error) {
        failures.push(error);
      }
    }
    try {
      await this.settling.redeliver({ limit: undeliveredVerdictsPerSweep });
    } catch (error) {
      failures.push(error);
    }
    if (failures.length > 0) {
      throw new AggregateError(
        failures,
        'The sweep failed after it gave up on renders',
      );
    }
    return failed.length;
  }

  private async end(props: {
    render: ArtifactRenderRecord;
    claimId: string;
    result: RenderResult;
  }): Promise<void> {
    const { render, claimId, result } = props;
    const target = {
      versionId: render.versionId,
      variantKey: render.variantKey,
      width: render.width,
    };

    if (result.outcome === 'rendered') {
      const png = Buffer.from(result.png, 'base64');
      if (
        png.byteLength > artifactRenderLimits.thumbnailMaxBytes ||
        !png.subarray(0, pngSignature.length).equals(pngSignature)
      ) {
        throw new RenderThumbnailInvalidError();
      }
      await this.renders.complete({
        ...target,
        claimId,
        overflowPx: result.overflowPx,
        thumbnailSha256: await this.thumbnails.keep({ png }),
      });
    } else if (render.attempts >= artifactRenderLimits.maxAttempts) {
      await this.renders.fail({ ...target, claimId, failure: result.message });
    } else {
      await this.renders.release({ claimId });
    }
  }

  private async jobFor(
    render: ArtifactRenderRecord,
  ): Promise<RenderJob | null> {
    const found = await this.artifacts.findVersion({
      versionId: render.versionId,
    });
    const variant = found?.version.variants.find(
      ({ key }) => key === render.variantKey,
    );
    if (found === null || variant === undefined) {
      return null;
    }

    const stored = await this.store.get(
      ArtifactObjectKeys.of({
        principalId: found.artifact.principalId,
        sha256: variant.sha256,
      }),
    );
    if (stored === null) {
      return null;
    }
    if (render.claimId === null) {
      return null;
    }
    return {
      id: render.claimId,
      versionId: render.versionId,
      variantKey: render.variantKey,
      mediaType: variant.mediaType,
      width: render.width,
      content: Buffer.from(stored.bytes).toString('base64'),
    };
  }
}
