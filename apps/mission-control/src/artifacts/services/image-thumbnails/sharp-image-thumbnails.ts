import sharp from 'sharp';
import { z } from 'zod';

import type { ArtifactMediaType } from '#src/artifacts/contracts/artifact-records.ts';
import type { ImageThumbnails } from '#src/artifacts/services/image-thumbnails/image-thumbnails.ts';

const sharpImageThumbnailsPropsSchema = z.object({
  keepAsIsMaxBytes: z
    .number()
    .int()
    .min(0)
    .default(256 * 1024)
    .describe('The largest PNG that is kept as its own thumbnail.'),
  maxInputPixels: z
    .number()
    .int()
    .min(1)
    .default(50_000_000)
    .describe('The most pixels an image may hold before it is not decoded.'),
});

/** Makes image thumbnails with libvips. A PNG that is narrow enough and small enough is its own thumbnail; anything else is scaled down, never up, and written as a PNG, because thumbnails are served as PNGs. */
export class SharpImageThumbnails implements ImageThumbnails {
  private readonly props: z.output<typeof sharpImageThumbnailsPropsSchema>;

  constructor(props: z.input<typeof sharpImageThumbnailsPropsSchema> = {}) {
    this.props = sharpImageThumbnailsPropsSchema.parse(props);
  }

  async make(props: {
    bytes: Uint8Array;
    mediaType: ArtifactMediaType;
    maxWidth: number;
  }): Promise<Uint8Array | null> {
    try {
      const image = sharp(props.bytes, {
        limitInputPixels: this.props.maxInputPixels,
        failOn: 'error',
      });
      const { width } = await image.metadata();
      if (width === undefined) {
        return null;
      }

      const fitsAsIs =
        props.mediaType === 'image/png' &&
        width <= props.maxWidth &&
        props.bytes.byteLength <= this.props.keepAsIsMaxBytes;
      if (fitsAsIs) {
        return props.bytes;
      }
      return await image
        .resize({ width: props.maxWidth, withoutEnlargement: true })
        .png()
        .toBuffer();
    } catch {
      return null;
    }
  }
}
