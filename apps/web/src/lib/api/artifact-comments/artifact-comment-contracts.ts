import { z } from 'zod';
import { artifactAnchorSchema } from '#lib/artifacts/artifact-messages.ts';
import { artifactTextAnchorSchema } from '#lib/artifacts/passages/artifact-text-anchor.ts';

export const artifactCommentSchema = z.object({
  id: z.uuid(),
  artifactId: z.uuid(),
  version: z.number().int().describe('The version it was made on.'),
  variantKey: z.string().nullable(),
  authorName: z.string(),
  body: z.string(),
  anchor: artifactAnchorSchema
    .nullable()
    .describe('Where the comment is pinned. `null` for a general note.'),
  textAnchor: artifactTextAnchorSchema
    .nullable()
    .describe('The passage of a document it is pinned to. `null` otherwise.'),
  number: z.number().int().min(1),
  status: z
    .enum(['open', 'addressed', 'resolved'])
    .describe(
      'Waiting on the agent, answered by a newer version, or closed by its author.',
    ),
  addressedInVersion: z.number().int().nullable(),
  createdAt: z.coerce.date(),
});

export const artifactCommentsSchema = z.object({
  comments: z.array(artifactCommentSchema),
});

export type ArtifactComment = z.infer<typeof artifactCommentSchema>;
