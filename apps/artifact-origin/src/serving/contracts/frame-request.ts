import { z } from 'zod';

export const frameThemes = ['disciplined', 'characters'] as const;
export const frameModes = ['light', 'dark'] as const;

/** The path of a frame request. An id that is not a UUID names no version, so it is a 404 rather than a validation error. */
export const frameParamsSchema = z.object({
  versionId: z.uuid(),
  variantKey: z.string().min(1).max(100),
});

/** How a frame is shown. Anything missing or malformed falls back, so a frame opened without a parent still draws. */
export const frameQuerySchema = z.object({
  theme: z.enum(frameThemes).catch('disciplined'),
  mode: z.enum(frameModes).catch('light'),
  width: z.coerce
    .number()
    .int()
    .min(1)
    .max(4000)
    .nullable()
    .catch(null)
    .describe('The CSS pixel width the parent shows the frame at.'),
  nonce: z
    .string()
    .regex(/^[\w-]{8,64}$/u)
    .catch('')
    .describe(
      'The parent’s per-frame token, echoed on every message so the parent can tell its own frame from any other window. Empty when no parent supplied one.',
    ),
});

export type FrameParams = z.output<typeof frameParamsSchema>;
export type FrameQuery = z.output<typeof frameQuerySchema>;

/** The path of a thumbnail request: the content hash of a PNG. */
export const thumbnailParamsSchema = z.object({
  file: z
    .string()
    .regex(/^[a-f0-9]{64}\.png$/u)
    .transform((file) => file.slice(0, -'.png'.length)),
});
