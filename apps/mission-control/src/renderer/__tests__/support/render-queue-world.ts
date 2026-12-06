import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { InMemoryArtifactWorld } from '#src/artifacts/__tests__/support/in-memory-artifact-world.ts';
import { InMemoryObjectStore } from '#src/artifacts/__tests__/support/in-memory-object-store.ts';
import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import { ObjectThumbnailStore } from '#src/artifacts/services/thumbnail-store/object-thumbnail-store.ts';
import type { RenderResult } from '#src/renderer/contracts/render-job.ts';
import { RecordingVerdicts } from '#src/renderer/__tests__/support/recording-verdicts.ts';
import { StoredArtifactRenderJobs } from '#src/renderer/services/artifact-render-jobs/stored-artifact-render-jobs.ts';
import { StoredArtifactRenderSettling } from '#src/renderer/services/artifact-render-settling/artifact-render-settling.ts';

const { envelope, version } = ArtifactFixtures;

/** A render queue over in-memory artifacts holding one version with one pending compact render of an HTML variant whose content is stored. */
export class RenderQueueWorld {
  readonly world = new InMemoryArtifactWorld();
  readonly store = new InMemoryObjectStore();
  readonly verdicts = new RecordingVerdicts();
  readonly jobs: StoredArtifactRenderJobs;

  private constructor() {
    this.jobs = new StoredArtifactRenderJobs({
      renders: this.world.renders,
      artifacts: this.world.artifacts,
      store: this.store,
      thumbnails: new ObjectThumbnailStore({ store: this.store }),
      settling: new StoredArtifactRenderSettling({
        artifacts: this.world.artifacts,
        renders: this.world.renders,
        verdicts: this.verdicts,
      }),
    });
  }

  /** Removes the variant's content, so a render of it can no longer be handed out. */
  async deleteContent(): Promise<void> {
    await this.store.delete(RenderQueueWorld.contentKey());
  }

  /** Has the render drawn as `result` until its version settles, with the verdicts failing to be told on the last report, and answers the render's id. A failed result is reported on every attempt, since the queue tries a render three times before it gives up on it. */
  async settleButFailToTell(result: RenderResult): Promise<string> {
    if (result.outcome === 'failed') {
      for (let attempt = 1; attempt < 3; attempt += 1) {
        const earlier = await this.jobs.claim();
        await this.jobs.report({ id: earlier?.id ?? '', result });
      }
    }
    const job = await this.jobs.claim();
    this.verdicts.failTimes = 1;
    await this.jobs
      .report({ id: job?.id ?? '', result })
      .catch(() => undefined);
    return job?.id ?? '';
  }

  static async create(): Promise<RenderQueueWorld> {
    const queue = new RenderQueueWorld();
    await queue.world.artifacts.recordVersion(version(envelope(1)));
    await queue.store.put(
      RenderQueueWorld.contentKey(),
      Buffer.from('<p>page</p>'),
      'text/html',
    );
    await queue.world.renders.queue({
      versionId: envelope(1),
      variantKey: 'a',
      width: 'compact',
    });
    return queue;
  }

  private static contentKey(): string {
    return ArtifactObjectKeys.of({
      principalId: artifactPrincipals.first,
      sha256: ArtifactFixtures.SHA,
    });
  }
}
