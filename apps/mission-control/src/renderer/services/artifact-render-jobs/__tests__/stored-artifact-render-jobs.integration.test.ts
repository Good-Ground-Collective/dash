import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import { RenderQueueWorld } from '#src/renderer/__tests__/support/render-queue-world.ts';
import { RenderNotFoundError } from '#src/renderer/errors.ts';
import { FakeRenderer } from '#src/renderer/__tests__/support/fake-renderer.ts';

const { envelope } = ArtifactFixtures;

const noon = new Date('2026-12-05T12:00:00.000Z');

let queue: RenderQueueWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: noon });
  queue = await RenderQueueWorld.create();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('StoredArtifactRenderJobs when telling the verdicts fails after the version settled', () => {
  const outcomes = [
    ['accepted', FakeRenderer.FITS],
    ['rejected', { outcome: 'failed', message: 'It threw.' }],
  ] as const;

  it.each(outcomes)(
    'tells a version that settled %s again when the same result is reported again, once',
    async (status, result) => {
      const id = await queue.settleButFailToTell(result);

      await queue.jobs.report({ id, result });
      await queue.jobs.report({ id, result });

      expect(queue.verdicts.told).toMatchObject([
        { version: { status }, redelivery: true },
      ]);
    },
  );

  it.each(outcomes)(
    'tells a version that settled %s on the next sweep, once',
    async (status, result) => {
      await queue.settleButFailToTell(result);

      await queue.jobs.sweep({ now: new Date() });
      await queue.jobs.sweep({ now: new Date() });

      expect(queue.verdicts.told).toMatchObject([
        { version: { status }, redelivery: true },
      ]);
    },
  );
});

describe('StoredArtifactRenderJobs when telling the verdicts fails on the claim path or in the sweep', () => {
  it('tells a version rejected on the claim path on the next sweep', async () => {
    await queue.deleteContent();
    queue.verdicts.failTimes = 1;
    await expect(queue.jobs.claim()).rejects.toThrow(
      'The verdicts are unavailable',
    );

    await queue.jobs.sweep({ now: new Date() });

    expect(queue.verdicts.told).toMatchObject([
      { version: { status: 'rejected' }, redelivery: true },
    ]);
  });

  it('keeps trying the sweep for a version it cannot tell, and tells it once it can', async () => {
    await queue.settleButFailToTell(FakeRenderer.FITS);
    queue.verdicts.failTimes = 1;

    await expect(queue.jobs.sweep({ now: new Date() })).rejects.toBeInstanceOf(
      AggregateError,
    );
    await queue.jobs.sweep({ now: new Date() });

    expect(queue.verdicts.told).toHaveLength(1);
  });

  it('tells the verdict first delivered to nobody as new, not as a retry', async () => {
    const job = await queue.jobs.claim();

    await queue.jobs.report({ id: job?.id ?? '', result: FakeRenderer.FITS });

    expect(queue.verdicts.told).toMatchObject([{ redelivery: false }]);
  });
});

describe('StoredArtifactRenderJobs when settling fails after the last render ended', () => {
  const outcomes = [
    ['accepted', 'markAccepted', FakeRenderer.FITS],
    ['rejected', 'markRejected', { outcome: 'failed', message: 'It threw.' }],
  ] as const;

  it.each(outcomes)(
    'settles the version %s on the next sweep and tells it once',
    async (status, marking, result) => {
      const spy = vi
        .spyOn(queue.world.artifacts, marking)
        .mockRejectedValueOnce(new Error('The database is unavailable'));
      for (
        let attempt = 1;
        attempt < 3 && result.outcome === 'failed';
        attempt += 1
      ) {
        const earlier = await queue.jobs.claim();
        await queue.jobs.report({ id: earlier?.id ?? '', result });
      }
      const job = await queue.jobs.claim();
      await expect(
        queue.jobs.report({ id: job?.id ?? '', result }),
      ).rejects.toThrow('The database is unavailable');
      expect(queue.verdicts.told).toEqual([]);

      await queue.jobs.sweep({ now: new Date() });
      await queue.jobs.sweep({ now: new Date() });

      expect(spy).toHaveBeenCalledTimes(2);
      expect(queue.verdicts.told).toMatchObject([
        { version: { status }, redelivery: false },
      ]);
    },
  );

  it('settles a version rejected for missing content on the next sweep, once', async () => {
    await queue.deleteContent();
    vi.spyOn(queue.world.artifacts, 'markRejected').mockRejectedValueOnce(
      new Error('The database is unavailable'),
    );
    await expect(queue.jobs.claim()).rejects.toThrow(
      'The database is unavailable',
    );

    await queue.jobs.sweep({ now: new Date() });
    await queue.jobs.sweep({ now: new Date() });

    expect(queue.verdicts.told).toMatchObject([
      { version: { status: 'rejected' }, redelivery: false },
    ]);
  });
});

describe('StoredArtifactRenderJobs when a result arrives under a claim that was replaced', () => {
  async function reclaimedAfterStaling() {
    const first = await queue.jobs.claim();
    vi.setSystemTime(new Date(noon.getTime() + 121_000));
    const second = await queue.jobs.claim();
    return { first, second };
  }

  async function render() {
    const renders = await queue.world.renders.forVersion({
      versionId: envelope(1),
    });
    return renders[0];
  }

  it('refuses a failure, leaves the render pending under the newer claim with its attempts, and takes the newer claim’s drawn page', async () => {
    const { first, second } = await reclaimedAfterStaling();
    const before = await render();

    await expect(
      queue.jobs.report({
        id: first?.id ?? '',
        result: { outcome: 'failed', message: 'It threw.' },
      }),
    ).rejects.toBeInstanceOf(RenderNotFoundError);

    expect(first?.id).not.toBe(second?.id);
    expect(await render()).toEqual(before);
    expect(before).toMatchObject({
      status: 'pending',
      claimId: second?.id,
      attempts: 2,
    });
    await queue.jobs.report({
      id: second?.id ?? '',
      result: FakeRenderer.FITS,
    });
    expect(await render()).toMatchObject({ status: 'ok' });
  });

  it('refuses a drawn page', async () => {
    const { first, second } = await reclaimedAfterStaling();

    await expect(
      queue.jobs.report({ id: first?.id ?? '', result: FakeRenderer.FITS }),
    ).rejects.toBeInstanceOf(RenderNotFoundError);

    expect(await render()).toMatchObject({
      status: 'pending',
      claimId: second?.id,
    });
  });
});
