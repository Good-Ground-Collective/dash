import { ResponseHeaders } from '@dash/artifact-origin/response-headers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PageRenderFailedError } from '#src/rendering/errors.ts';
import { FixturePages } from '#src/rendering/services/page-renderer/__tests__/support/fixture-pages.ts';
import { ChromiumPageRenderer } from '#src/rendering/services/page-renderer/chromium-page-renderer.ts';
import { FakeHttpServer } from '#src/rendering/services/render-jobs/__tests__/support/fake-http-server.ts';

const pngSignature = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

class PngFile {
  static dimensionsOf(png: Uint8Array) {
    const bytes = Buffer.from(png);
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
}

const headers = new ResponseHeaders({ webOrigin: 'https://dash.invalid' });

let renderer: ChromiumPageRenderer;

beforeAll(() => {
  renderer = new ChromiumPageRenderer({
    headers,
    loadTimeoutMilliseconds: 3000,
  });
});

afterAll(async () => {
  await renderer.close();
});

describe('ChromiumPageRenderer', () => {
  it('draws a page that fits, with no overflow and a PNG of the compact viewport', async () => {
    const drawn = await renderer.render({
      html: FixturePages.fits(),
      width: 'compact',
    });

    expect(drawn.overflowPx).toBe(0);
    expect(Buffer.from(drawn.png).subarray(0, 8)).toEqual(pngSignature);
    expect(PngFile.dimensionsOf(drawn.png)).toEqual({
      width: 420,
      height: 844,
    });
  });

  it('draws the wide viewport 1280 by 900', async () => {
    const drawn = await renderer.render({
      html: FixturePages.fits(),
      width: 'wide',
    });

    expect(PngFile.dimensionsOf(drawn.png)).toEqual({
      width: 1280,
      height: 900,
    });
  });

  it('measures how far a page overflows the viewport', async () => {
    const drawn = await renderer.render({
      html: FixturePages.wide(800),
      width: 'compact',
    });

    expect(drawn.overflowPx).toBe(380);
  });

  it('finds the same page fits the wide viewport', async () => {
    const drawn = await renderer.render({
      html: FixturePages.wide(800),
      width: 'wide',
    });

    expect(drawn.overflowPx).toBe(0);
  });

  it('fails a page whose script throws, saying what it threw', async () => {
    const failure = expect(
      renderer.render({ html: FixturePages.throwing(), width: 'compact' }),
    ).rejects;

    await failure.toBeInstanceOf(PageRenderFailedError);
    await failure.toThrow('The page threw: boom');
  });

  it('fails a page that never loads within the timeout', async () => {
    await expect(
      renderer.render({ html: FixturePages.hanging(), width: 'compact' }),
    ).rejects.toBeInstanceOf(PageRenderFailedError);
  });

  it('draws the next page after one failed', async () => {
    const drawn = await renderer.render({
      html: FixturePages.fits(),
      width: 'compact',
    });

    expect(drawn.overflowPx).toBe(0);
  });
});

describe('ChromiumPageRenderer with a render deadline', () => {
  it('fails a page that stalls while it is measured, and draws the next page', async () => {
    const bounded = new ChromiumPageRenderer({
      headers,
      loadTimeoutMilliseconds: 3000,
      renderTimeoutMilliseconds: 2000,
    });
    try {
      await expect(
        bounded.render({
          html: FixturePages.stallingWhenMeasured(),
          width: 'compact',
        }),
      ).rejects.toThrow(/did not finish drawing within 2 s/u);

      const next = await bounded.render({
        html: FixturePages.fits(),
        width: 'compact',
      });
      expect(next.overflowPx).toBe(0);
    } finally {
      await bounded.close();
    }
  });
});

describe('ChromiumPageRenderer under the artifact origin policy', () => {
  it.each([
    ['eval', FixturePages.evaluating()],
    ['new Function', FixturePages.constructingFunction()],
  ])(
    'fails a page whose script uses %s, which the origin policy refuses',
    async (_name, html) => {
      const failure = expect(
        renderer.render({ html, width: 'compact' }),
      ).rejects;

      await failure.toBeInstanceOf(PageRenderFailedError);
      await failure.toThrow('The page threw');
    },
  );
});

describe('ChromiumPageRenderer with a page Mission Control would turn away', () => {
  it('reports an overflow beyond what Mission Control accepts as the most it accepts', async () => {
    const drawn = await renderer.render({
      html: FixturePages.wide(250_000),
      width: 'compact',
    });

    expect(drawn.overflowPx).toBe(100_000);
  });

  it('fails a page whose picture is larger than the limit, saying so', async () => {
    const small = new ChromiumPageRenderer({
      headers,
      loadTimeoutMilliseconds: 3000,
      maxPngBytes: 1000,
    });
    try {
      const failure = expect(
        small.render({ html: FixturePages.fits(), width: 'compact' }),
      ).rejects;

      await failure.toBeInstanceOf(PageRenderFailedError);
      await failure.toThrow('too detailed to show as a thumbnail');
    } finally {
      await small.close();
    }
  });
});

describe('ChromiumPageRenderer with a page that reaches for the network', () => {
  let target: FakeHttpServer;

  beforeAll(async () => {
    target = await FakeHttpServer.start();
  });

  afterAll(async () => {
    await target.stop();
  });

  it('still draws the page, and no request ever leaves the browser', async () => {
    const drawn = await renderer.render({
      html: FixturePages.fetching(target.url),
      width: 'compact',
    });

    expect(drawn.overflowPx).toBe(0);
    expect(target.seen).toEqual([]);
  });
});
