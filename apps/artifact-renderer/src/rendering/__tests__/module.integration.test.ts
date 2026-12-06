import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  RunningRendererImage,
  type SampleJob,
} from '#src/rendering/__tests__/support/running-renderer-image.ts';
import { RendererImageConfig } from '#src/rendering/definitions/config/renderer-image-config.ts';
import { FixturePages } from '#src/rendering/services/page-renderer/__tests__/support/fixture-pages.ts';

const image = RendererImageConfig.fromEnvironment();

const sampleWithoutIds: Omit<SampleJob, 'id'>[] = [
  { variantKey: 'fits', width: 'compact', html: FixturePages.fits() },
  { variantKey: 'fits', width: 'wide', html: FixturePages.fits() },
  { variantKey: 'overflows', width: 'compact', html: FixturePages.wide(580) },
  { variantKey: 'overflows', width: 'wide', html: FixturePages.wide(580) },
];
const sample: SampleJob[] = sampleWithoutIds.map((job) => ({
  id: randomUUID(),
  ...job,
}));

let running: RunningRendererImage;

beforeAll(async () => {
  running = await RunningRendererImage.start({ image, jobs: sample });
  await running.resultsFor(sample, 120_000);
});

afterAll(async () => {
  await running.stop();
});

class SampleResults {
  static of(variantKey: string, width: string) {
    const job = sample.find((candidate) => {
      return candidate.variantKey === variantKey && candidate.width === width;
    });
    return running.results.get(job?.id ?? '');
  }
}

const resultOf = SampleResults.of;

describe('the artifact renderer image against a sample pair', () => {
  it('draws the page that fits at both widths with no overflow', () => {
    expect(resultOf('fits', 'compact')).toMatchObject({
      outcome: 'rendered',
      overflowPx: 0,
    });
    expect(resultOf('fits', 'wide')).toMatchObject({
      outcome: 'rendered',
      overflowPx: 0,
    });
  });

  it('measures the page that overflows the compact width and not the wide one', () => {
    expect(resultOf('overflows', 'compact')).toMatchObject({
      outcome: 'rendered',
      overflowPx: 160,
    });
    expect(resultOf('overflows', 'wide')).toMatchObject({
      outcome: 'rendered',
      overflowPx: 0,
    });
  });

  it('reports a PNG for every render', () => {
    for (const job of sample) {
      const result = running.results.get(job.id);
      const png = result?.outcome === 'rendered' ? result.png : '';
      expect(Buffer.from(png, 'base64').subarray(1, 4).toString()).toBe('PNG');
    }
  });
});

describe('the artifact renderer image as it runs', () => {
  it('runs as a user that is not root', async () => {
    expect(await RunningRendererImage.userId(image)).not.toBe(0);
  });

  it('holds the memory cap and init the deploy asks for', async () => {
    expect(await running.hostConfig()).toEqual({
      Memory: 768 * 1024 * 1024,
      Init: true,
    });
  });
});
