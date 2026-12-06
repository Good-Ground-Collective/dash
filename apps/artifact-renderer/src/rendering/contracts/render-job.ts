import { z } from 'zod';

/** A render Mission Control handed out, with the variant to draw. */
export const renderJobSchema = z.object({
  id: z.uuid().describe('The id the result is posted under.'),
  versionId: z.uuid(),
  variantKey: z.string(),
  mediaType: z
    .string()
    .describe(
      'Decides how the variant is drawn: Markdown and Mermaid are written as documents, anything else is HTML, and all go through the artifact origin’s frame.',
    ),
  width: z.enum(['compact', 'wide']),
  content: z.base64().describe('The variant as uploaded, in base64.'),
});

export type RenderJob = z.infer<typeof renderJobSchema>;

/** What a claim answers: a job, or null while none is waiting. */
export const renderClaimResponseSchema = z.object({
  job: renderJobSchema.nullable(),
});

/** What the renderer posts back for a job. */
export type RenderResult =
  | { outcome: 'rendered'; overflowPx: number; png: string }
  | { outcome: 'failed'; message: string };
