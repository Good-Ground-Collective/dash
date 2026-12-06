import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { SharpImageThumbnails } from '#src/artifacts/services/image-thumbnails/sharp-image-thumbnails.ts';

/** Images drawn for the tests, and what is read back from a thumbnail. */
class ImageFixtures {
  static async png(width: number, height: number) {
    return sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 40, g: 120, b: 200 },
      },
    })
      .png()
      .toBuffer();
  }

  static async jpeg(width: number, height: number) {
    return sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 40, g: 120, b: 200 },
      },
    })
      .jpeg()
      .toBuffer();
  }

  static async metadataOf(bytes: Uint8Array | null) {
    return sharp(bytes ?? new Uint8Array()).metadata();
  }
}

const { jpeg, metadataOf, png } = ImageFixtures;

describe('SharpImageThumbnails PNGs', () => {
  const thumbnails = new SharpImageThumbnails();

  it('keeps a small PNG that already fits as its own thumbnail', async () => {
    const image = await png(300, 200);

    const made = await thumbnails.make({
      bytes: image,
      mediaType: 'image/png',
      maxWidth: 420,
    });

    expect(made).toBe(image);
  });

  it('scales a wide PNG down to the width', async () => {
    const made = await thumbnails.make({
      bytes: await png(1600, 900),
      mediaType: 'image/png',
      maxWidth: 420,
    });

    expect((await metadataOf(made)).width).toBe(420);
  });
});

describe('SharpImageThumbnails other images', () => {
  const thumbnails = new SharpImageThumbnails();

  it('never scales an image up', async () => {
    const made = await thumbnails.make({
      bytes: await jpeg(100, 100),
      mediaType: 'image/jpeg',
      maxWidth: 420,
    });

    expect((await metadataOf(made)).width).toBe(100);
  });

  it('writes a PNG whatever the image was', async () => {
    const made = await thumbnails.make({
      bytes: await jpeg(500, 100),
      mediaType: 'image/jpeg',
      maxWidth: 420,
    });

    expect((await metadataOf(made)).format).toBe('png');
  });

  it('draws an SVG as a PNG', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#369"/></svg>',
    );

    const made = await thumbnails.make({
      bytes: svg,
      mediaType: 'image/svg+xml',
      maxWidth: 420,
    });

    expect((await metadataOf(made)).format).toBe('png');
  });

  it('answers null for bytes that are not an image', async () => {
    const made = await thumbnails.make({
      bytes: Buffer.from('not an image'),
      mediaType: 'image/png',
      maxWidth: 420,
    });

    expect(made).toBeNull();
  });
});
