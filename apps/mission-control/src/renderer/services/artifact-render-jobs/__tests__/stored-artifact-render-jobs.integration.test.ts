import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RenderQueueWorld } from '#src/renderer/__tests__/support/render-queue-world.ts';
import { FakeRenderer } from '#src/renderer/__tests__/support/fake-renderer.ts';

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
