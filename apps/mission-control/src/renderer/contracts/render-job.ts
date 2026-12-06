import {
  agentArtifactMediaTypes,
  agentArtifactWidths,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { artifactRenderLimits } from '#src/artifacts/definitions/artifact-render-limits/artifact-render-limits.ts';

/** A render the renderer took, with the bytes of the variant to draw. */
export const renderJobSchema = z.object({
  id: z
    .uuid()
    .describe(
      'Names this claim, not the render. A result posted under it is refused once the claim has been replaced.',
    ),
  versionId: z.uuid(),
  variantKey: z.string(),
  mediaType: z
    .enum(agentArtifactMediaTypes)
    .describe(
      'How the renderer draws the variant: Markdown and Mermaid as the artifact origin’s frame does, HTML as uploaded.',
    ),
  width: z
    .enum(agentArtifactWidths)
    .describe('`compact` is a 420 px viewport and `wide` a 1280 px one.'),
  content: z
    .base64()
    .describe('The variant, exactly as the agent uploaded it, in base64.'),
});

export type RenderJob = z.infer<typeof renderJobSchema>;

/** What a claim answers: the job taken, or null while none is waiting. */
export const renderClaimResponseSchema = z.object({
  job: renderJobSchema.nullable(),
});

export type RenderClaimResponse = z.infer<typeof renderClaimResponseSchema>;

/** How the renderer's attempt ended: it drew the page and measured it, or it could not. */
export const renderResultSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('rendered'),
    overflowPx: z
      .number()
      .int()
      .min(0)
      .max(100_000)
      .describe(
        'How many pixels the document is wider than the viewport, `scrollWidth - clientWidth`.',
      ),
    png: z
      .base64()
      .max(artifactRenderLimits.thumbnailMaxBase64Characters)
      .describe('A PNG of the viewport.'),
  }),
  z.object({
    outcome: z.literal('failed'),
    message: z
      .string()
      .min(1)
      .max(300)
      .describe(
        'Why the page could not be drawn, and any errors it threw. It is shown to the agent.',
      ),
  }),
]);

export type RenderResult = z.infer<typeof renderResultSchema>;

/** The largest body a result may arrive in: a PNG in base64 and a little more. */
export const renderResultBodyLimitBytes =
  artifactRenderLimits.thumbnailMaxBase64Characters + 4096;

export const renderParamsSchema = z.object({ id: z.uuid() });
