import { z } from 'zod';

import { artifactAudienceSchema } from '#src/services/artifact-publisher/artifact-request.js';
import type { ArtifactRequest } from '#src/services/artifact-publisher/artifact-request.js';

export const taskDocumentRequestSchema = z.object({
  mailboxRoot: z
    .string()
    .startsWith('/')
    .describe("The folder holding every session's mailbox."),
  sessionId: z.string().min(1).describe('The task session that publishes.'),
  title: z.string().min(1).max(200).describe('The title of the document.'),
  markdown: z
    .string()
    .min(1)
    .describe('The document. At most 2 MiB once encoded.'),
  links: z
    .custom<ArtifactRequest['links']>()
    .describe(
      'Where the document comes from, given explicitly: a task session runs no mission to infer them from.',
    ),
  audience: artifactAudienceSchema.describe('Who the document is for.'),
  signal: z
    .instanceof(AbortSignal)
    .optional()
    .describe('Aborting it ends the wait for the verdict.'),
});

export type TaskDocumentRequest = z.input<typeof taskDocumentRequestSchema>;

/** What Dash decided about the published document: `queued` when it has not decided yet. */
export interface TaskDocumentResult {
  artifactId: string;
  version: number;
  verdict: 'accepted' | 'rejected' | 'queued';
}
