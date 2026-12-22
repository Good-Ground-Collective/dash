import { z } from 'zod';

/** The most bytes one task image may have: 5 MiB. */
export const taskImageMaxBytes = 5 * 1024 * 1024;

/** Room above the cap so an image a little too large is refused with a reason instead of a 413. */
export const taskImageUploadHeadroomBytes = 64 * 1024;

/** The image types a person may send a chat. */
export const taskImageMediaTypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const taskImageMediaTypeSchema = z.enum(taskImageMediaTypes);

export type TaskImageMediaType = z.infer<typeof taskImageMediaTypeSchema>;
