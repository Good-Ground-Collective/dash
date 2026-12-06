import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { RenderQueueWorld } from '#src/renderer/__tests__/support/render-queue-world.ts';
import { FakeRenderer } from '#src/renderer/__tests__/support/fake-renderer.ts';

const { envelope } = ArtifactFixtures;

const noon = new Date('2026-12-05T12:00:00.000Z');
const minute = 60_000;

let queue: RenderQueueWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: noon });
  queue = await RenderQueueWorld.create();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('StoredArtifactRenderJobs claim', () => {
  it('answers the variant as base64 with the render’s width', async () => {
    const job = await queue.jobs.claim();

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
    await queue.deleteContent();

    expect(await queue.jobs.claim()).toBeNull();

    expect(
      await queue.world.renders.forVersion({ versionId: envelope(1) }),
    ).toMatchObject([
      { status: 'failed', failure: 'The content to draw is no longer stored.' },
    ]);
    expect(queue.verdicts.told).toMatchObject([
      {
        version: { status: 'rejected', problems: [{ code: 'render-failed' }] },
      },
    ]);
  });
});

describe('StoredArtifactRenderJobs sweep', () => {
  async function claimThreeTimesAndGoQuiet(): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await queue.jobs.claim()).not.toBeNull();
      vi.setSystemTime(new Date(Date.now() + 3 * minute));
    }
  }

  it('gives up on a render claimed three times that never answered, and rejects its version', async () => {
    await claimThreeTimesAndGoQuiet();

    expect(await queue.jobs.claim()).toBeNull();
    expect(await queue.jobs.sweep({ now: new Date() })).toBe(1);

    expect(
      await queue.world.renders.forVersion({ versionId: envelope(1) }),
    ).toMatchObject([
      { status: 'failed', failure: 'The renderer did not finish it.' },
    ]);
    expect(queue.verdicts.told).toMatchObject([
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
    await queue.jobs.claim();

    expect(await queue.jobs.sweep({ now: new Date() })).toBe(0);
    expect(queue.verdicts.told).toEqual([]);
  });
});

describe('StoredArtifactRenderJobs sweep of renders nobody claimed', () => {
  it('fails a render no renderer claimed within ten minutes, and rejects its version', async () => {
    expect(
      await queue.jobs.sweep({ now: new Date(noon.getTime() + 11 * minute) }),
    ).toBe(1);

    expect(
      await queue.world.renders.forVersion({ versionId: envelope(1) }),
    ).toMatchObject([
      { status: 'failed', failure: 'No renderer took it in time.' },
    ]);
    expect(queue.verdicts.told).toMatchObject([
      {
        version: {
          status: 'rejected',
          problems: [
            {
              code: 'render-failed',
              message:
                'Variant “a” could not be rendered at 420 px: No renderer took it in time.',
            },
          ],
        },
      },
    ]);
  });

  it('leaves a render that has waited less than ten minutes alone', async () => {
    expect(
      await queue.jobs.sweep({ now: new Date(noon.getTime() + 9 * minute) }),
    ).toBe(0);

    expect(
      await queue.world.renders.forVersion({ versionId: envelope(1) }),
    ).toMatchObject([{ status: 'pending' }]);
    expect(queue.verdicts.told).toEqual([]);
  });

  it('keeps handing a claimed render out again after two minutes, however long ago it was queued', async () => {
    await queue.jobs.claim();
    vi.setSystemTime(new Date(noon.getTime() + 11 * minute));

    expect(await queue.jobs.sweep({ now: new Date() })).toBe(0);
    expect(await queue.jobs.claim()).not.toBeNull();
  });
});

describe('StoredArtifactRenderJobs report', () => {
  it('accepts the version and tells the verdicts once its only render is drawn', async () => {
    const job = await queue.jobs.claim();

    await queue.jobs.report({ id: job?.id ?? '', result: FakeRenderer.FITS });

    expect(queue.verdicts.told).toMatchObject([
      {
        artifact: { principalId: artifactPrincipals.first },
        version: { status: 'accepted' },
      },
    ]);
  });

  it('settles a version once when the same result arrives again', async () => {
    const job = await queue.jobs.claim();
    await queue.jobs.report({ id: job?.id ?? '', result: FakeRenderer.FITS });

    await queue.jobs.report({ id: job?.id ?? '', result: FakeRenderer.FITS });

    expect(queue.verdicts.told).toHaveLength(1);
  });
});
