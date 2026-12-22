import sharp from 'sharp';

import type { TaskImageMediaType } from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';

const mediaTypeOfFormat = new Map<string, TaskImageMediaType>([
  ['png', 'image/png'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
]);

/** Tells what an image is from its own bytes, so the type a browser claims for it is never trusted. */
export class TaskImageMedia {
  /** The image type of `bytes`, or `null` when they are not a PNG, JPEG or WebP image that can be read. */
  static async of(bytes: Uint8Array): Promise<TaskImageMediaType | null> {
    try {
      const { format } = await sharp(bytes, { failOn: 'error' }).metadata();
      return mediaTypeOfFormat.get(format ?? '') ?? null;
    } catch {
      return null;
    }
  }
}
