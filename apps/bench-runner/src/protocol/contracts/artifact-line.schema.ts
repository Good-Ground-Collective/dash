import { z } from 'zod';

export const artifactLineSchema = z.object({
  type: z.literal('artifact'),
  artifactId: z.string().describe('The published artifact'),
  version: z.number().int().describe('Version that was published'),
  verdict: z
    .enum(['accepted', 'rejected', 'queued'])
    .describe('What Dash decided about the version'),
});

export type ArtifactLine = z.infer<typeof artifactLineSchema>;
