import { agentArtifactKinds } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { ArtifactLibraryCursor } from '#src/artifacts/definitions/artifact-library-cursors/artifact-library-cursor.ts';

export const artifactLibraryQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(30)
    .describe('How many artifacts a page holds.'),
  cursor: ArtifactLibraryCursor.SCHEMA.optional().describe(
    'The `next` of the page before, to read the page after it.',
  ),
  kind: z
    .enum(agentArtifactKinds)
    .optional()
    .describe('Only artifacts whose newest accepted version is of this kind.'),
  query: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((text) => !text.includes('\u0000'), {
      error: 'A search cannot hold a NUL character.',
    })
    .optional()
    .describe('Only artifacts whose title contains this text, in any case.'),
});

export const artifactLibraryParamsSchema = z.object({ artifactId: z.uuid() });
