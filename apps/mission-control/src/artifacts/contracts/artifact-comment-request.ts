import { artifactComment } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { ArtifactCommentAnchor } from '#src/artifacts/contracts/artifact-comment-records.ts';
import { artifactCommentStatuses } from '#src/artifacts/definitions/artifact-comment-statuses/artifact-comment-statuses.ts';

const carried = artifactComment.payload.pick({
  variantKey: true,
  body: true,
  anchor: true,
});

/** What a person sends to comment on an artifact. The body, variant and anchor have the bounds the `artifact.comment` message carries to the agent. */
export const artifactCommentRequestSchema = carried.extend({
  version: z
    .number()
    .int()
    .min(1)
    .max(999)
    .describe('The version of the artifact the person was looking at.'),
});

export type ArtifactCommentRequest = z.infer<
  typeof artifactCommentRequestSchema
>;

/** A comment as the browser reads it. */
export const artifactCommentResponseSchema = z.object({
  id: z.uuid(),
  artifactId: z.uuid(),
  version: z.number().int(),
  variantKey: z.string().nullable(),
  authorUserId: z.uuid(),
  authorName: z.string(),
  body: z.string(),
  anchor: z
    .custom<ArtifactCommentAnchor>()
    .nullable()
    .describe('Where on the artifact the comment is pinned, if it is.'),
  number: z.number().int().min(1),
  status: z.enum(artifactCommentStatuses),
  addressedInVersion: z.number().int().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type ArtifactCommentResponse = z.infer<
  typeof artifactCommentResponseSchema
>;

export const artifactCommentsResponseSchema = z.object({
  comments: z.array(artifactCommentResponseSchema),
});
