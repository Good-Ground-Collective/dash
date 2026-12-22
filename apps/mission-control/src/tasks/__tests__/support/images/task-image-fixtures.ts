import { createHash } from 'node:crypto';

import sharp from 'sharp';

/** Real images to upload, and the digest that names each. */
export class TaskImageFixtures {
  /** A small PNG whose pixels are `shade`, so two shades are two different images. */
  static async png(shade = 0): Promise<Buffer> {
    return sharp({
      create: {
        width: 4,
        height: 4,
        channels: 3,
        background: { r: shade, g: shade, b: shade },
      },
    })
      .png()
      .toBuffer();
  }

  static async jpeg(): Promise<Buffer> {
    return sharp({
      create: {
        width: 4,
        height: 4,
        channels: 3,
        background: { r: 200, g: 10, b: 10 },
      },
    })
      .jpeg()
      .toBuffer();
  }

  static async webp(): Promise<Buffer> {
    return sharp({
      create: {
        width: 4,
        height: 4,
        channels: 3,
        background: { r: 10, g: 10, b: 200 },
      },
    })
      .webp()
      .toBuffer();
  }

  static async gif(): Promise<Buffer> {
    return sharp({
      create: {
        width: 4,
        height: 4,
        channels: 3,
        background: { r: 10, g: 200, b: 10 },
      },
    })
      .gif()
      .toBuffer();
  }

  /** A PNG padded past `bytes`, which still reads as a PNG because the decoder stops at its end chunk. */
  static async pngOfAtLeast(bytes: number): Promise<Buffer> {
    const png = await TaskImageFixtures.png(7);
    return Buffer.concat([png, Buffer.alloc(bytes - png.byteLength + 1)]);
  }

  static sha256(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex');
  }
}
