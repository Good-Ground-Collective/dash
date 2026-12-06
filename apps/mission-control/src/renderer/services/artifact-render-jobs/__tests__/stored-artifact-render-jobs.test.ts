import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { InMemoryArtifactWorld } from '#src/artifacts/__tests__/support/in-memory-artifact-world.ts';
import { InMemoryObjectStore } from '#src/artifacts/__tests__/support/in-memory-object-store.ts';
import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactObjectKeys } from '#src/artifacts/contracts/artifact-object-keys.ts';
import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';
import { ObjectThumbnailStore } from '#src/artifacts/services/thumbnail-store/object-thumbnail-store.ts';
import { FakeRenderer } from '#src/renderer/__tests__/support/fake-renderer.ts';
import { StoredArtifactRenderJobs } from '#src/renderer/services/artifact-render-jobs/stored-artifact-render-jobs.ts';
import { StoredArtifactRenderSettling } from '#src/renderer/services/artifact-render-settling/artifact-render-settling.ts';

const { envelope, version } = ArtifactFixtures;

const noon = new Date('2026-12-05T12:00:00.000Z');
const minute = 60_000;

class RecordingVerdicts implements ArtifactVerdicts {
  readonly told: {
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  }[] = [];

  async settled(props: {
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
  }): Promise<void> {
    this.told.push({ artifact: props.artifact, version: props.version });
  }
}

let world: InMemoryArtifactWorld;
let store: InMemoryObjectStore;
let verdicts: RecordingVerdicts;
let jobs: StoredArtifactRenderJobs;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: noon });
  world = new InMemoryArtifactWorld();
  store = new InMemoryObjectStore();
  verdicts = new RecordingVerdicts();
  jobs = new StoredArtifactRenderJobs({
    renders: world.renders,
    artifacts: world.artifacts,
    store,
    thumbnails: new ObjectThumbnailStore({ store }),
    settling: new StoredArtifactRenderSettling({
      artifacts: world.artifacts,
      renders: world.renders,
      verdicts,
    }),
  });
  await world.artifacts.recordVersion(version(envelope(1)));
  await store.put(
    ArtifactObjectKeys.of({
      principalId: artifactPrincipals.first,
      sha256: ArtifactFixtures.SHA,
    }),
    Buffer.from('<p>page</p>'),
    'text/html',
  );
  await world.renders.queue({
    versionId: envelope(1),
    variantKey: 'a',
    width: 'compact',
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('StoredArtifactRenderJobs claim', () => {
  it('answers the variant as base64 with the render’s width', async () => {
    const job = await jobs.claim();

    expect(job).toMatchObject({
      versionId: envelope(1),
      variantKey: 'a',
      width: 'compact',
    });
    expect(Buffer.from(job?.content ?? '', 'base64').toString()).toBe(
      '<p>page</p>',
    );
  });

  it('fails a render whose content is gone, settles its version, and goes on to the next', async () => {
    await store.delete(
      ArtifactObjectKeys.of({
        principalId: artifactPrincipals.first,
        sha256: ArtifactFixtures.SHA,
      }),
    );

    expect(await jobs.claim()).toBeNull();

    expect(
      await world.renders.forVersion({ versionId: envelope(1) }),
    ).toMatchObject([
      { status: 'failed', failure: 'The content to draw is no longer stored.' },
    ]);
    expect(verdicts.told).toMatchObject([
      {
        version: { status: 'rejected', problems: [{ code: 'render-failed' }] },
      },
    ]);
  });
});

describe('StoredArtifactRenderJobs sweep', () => {
  async function claimThreeTimesAndGoQuiet(): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await jobs.claim()).not.toBeNull();
      vi.setSystemTime(new Date(Date.now() + 3 * minute));
    }
  }

  it('gives up on a render claimed three times that never answered, and rejects its version', async () => {
    await claimThreeTimesAndGoQuiet();

    expect(await jobs.claim()).toBeNull();
    expect(await jobs.sweep({ now: new Date() })).toBe(1);

    expect(
      await world.renders.forVersion({ versionId: envelope(1) }),
    ).toMatchObject([
      { status: 'failed', failure: 'The renderer did not finish it.' },
    ]);
    expect(verdicts.told).toMatchObject([
      {
        version: {
          status: 'rejected',
          problems: [
            {
              code: 'render-failed',
              width: 'compact',
              message:
                'Variant “a” could not be rendered at 420 px: The renderer did not finish it.',
            },
          ],
        },
      },
    ]);
  });

  it('leaves a render still within its claim alone', async () => {
    await jobs.claim();

    expect(await jobs.sweep({ now: new Date() })).toBe(0);
    expect(verdicts.told).toEqual([]);
  });
});

describe('StoredArtifactRenderJobs report', () => {
  it('accepts the version and tells the verdicts once its only render is drawn', async () => {
    const job = await jobs.claim();

    await jobs.report({ id: job?.id ?? '', result: FakeRenderer.FITS });

    expect(verdicts.told).toMatchObject([
      {
        artifact: { principalId: artifactPrincipals.first },
        version: { status: 'accepted' },
      },
    ]);
  });

  it('settles a version once when the same result arrives again', async () => {
    const job = await jobs.claim();
    await jobs.report({ id: job?.id ?? '', result: FakeRenderer.FITS });

    await jobs.report({ id: job?.id ?? '', result: FakeRenderer.FITS });

    expect(verdicts.told).toHaveLength(1);
  });
});
