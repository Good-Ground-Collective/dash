import { z } from 'zod';

import { agentHeartbeatParamsSchema } from '#src/agents/contracts/agent-heartbeat.ts';

/** The most bytes of content one variant may have, as `agent.artifact` caps it. */
export const artifactContentMaxBytes = 2 * 1024 * 1024;

/** Room above the cap so content a little too large is refused with a reason instead of a 413. */
export const artifactUploadHeadroomBytes = 64 * 1024;

export const artifactUploadParamsSchema = agentHeartbeatParamsSchema.extend({
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .describe('The lowercase hex sha256 digest of the content.'),
});

export const artifactUploadHeadersSchema = z.object({
  'x-artifact-media-type': z
    .string()
    .optional()
    .describe(
      'The media type of the content, one `agent.artifact` allows. The request itself is `application/octet-stream`.',
    ),
});

export const artifactUploadIssueSchema = z.enum([
  'too-large',
  'hash-mismatch',
  'unsupported-media-type',
]);

export type ArtifactUploadIssue = z.infer<typeof artifactUploadIssueSchema>;

export const artifactUploadStoredSchema = z.object({
  sha256: z.string(),
  bytes: z.number().int(),
});

export const artifactUploadRefusedSchema = z.object({
  issue: artifactUploadIssueSchema.describe(
    '`too-large` is over 2 MiB, `hash-mismatch` is content that does not hash to the path, and `unsupported-media-type` is a media type `agent.artifact` does not allow.',
  ),
  message: z.string(),
});

/** How an upload ended: stored for the first time, already held, or refused for the issue it names. */
export type ArtifactUploadResult =
  | { outcome: 'created' | 'duplicate'; sha256: string; bytes: number }
  | { outcome: 'refused'; issue: ArtifactUploadIssue; message: string };
