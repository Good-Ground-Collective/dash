import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import { identifier } from '#src/messages/agent/agent-identifiers.js';
import { agentLinks } from '#src/messages/agent/agent-question.js';

/** What an artifact is, which decides how Dash renders it. */
export const agentArtifactKinds = [
  'html',
  'image',
  'markdown',
  'document',
  'mermaid',
] as const;

/** The widths an artifact is designed for: a phone-width column or a full-width pane. */
export const agentArtifactWidths = ['compact', 'wide'] as const;

/** The media types a variant's content can have. Closed, so a consumer never renders a type it doesn't know. */
export const agentArtifactMediaTypes = [
  'text/html',
  'text/markdown',
  'text/vnd.mermaid',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
] as const;

/** One version of one artifact an agent hands Dash to look at. The content travels beside the envelope, never inside it. */
export const agentArtifact = new MessageDefinition({
  kind: 'agent.artifact',
  version: '1.2',
  payload: z.object({
    sessionId: identifier.describe(
      'The harness session that made the artifact.',
    ),
    agentId: identifier
      .optional()
      .describe(
        'Set only for a subagent, so readers can roll it up under its parent session.',
      ),
    artifactId: z
      .uuid()
      .describe(
        'Identifies the artifact across its versions. The envelope `id` identifies this version.',
      ),
    version: z
      .number()
      .int()
      .min(1)
      .max(999)
      .describe(
        'The version of the artifact. A revision keeps `artifactId` and raises this.',
      ),
    title: z
      .string()
      .min(1)
      .max(200)
      .describe('The artifact as titled for a reader.'),
    kind: z
      .enum(agentArtifactKinds)
      .describe(
        "What the artifact is. Each variant's `mediaType` must agree; consumers check this.",
      ),
    widths: z
      .array(z.enum(agentArtifactWidths))
      .min(1)
      .max(2)
      .describe(
        'The widths the artifact is designed for. Distinct values; consumers check this.',
      ),
    links: agentLinks
      .optional()
      .describe(
        'Where the artifact comes from, so a reader can join it to a ticket or pull request.',
      ),
    audience: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(
        'Who the artifact is for. `owner` means it was made for the owner to look at; `record` means it is kept as evidence. An open string: any other value is accepted and treated as `record`.',
      ),
    variants: z
      .array(
        z.object({
          key: z
            .string()
            .min(1)
            .max(32)
            .regex(/^[A-Za-z0-9_-]+$/)
            .describe(
              'Names the variant. Unique within the message; consumers check this.',
            ),
          label: z
            .string()
            .min(1)
            .max(200)
            .describe('The variant as labelled for a reader.'),
          description: z
            .string()
            .min(1)
            .max(500)
            .optional()
            .describe('How this variant differs from the others.'),
          content: z
            .object({
              sha256: z
                .string()
                .regex(/^[0-9a-f]{64}$/)
                .describe(
                  'Names the content file under the session mailbox `artifacts/` folder. A consumer verifies it against the bytes.',
                ),
              bytes: z
                .number()
                .int()
                .min(1)
                .max(2097152)
                .describe('The size of the content in bytes.'),
              mediaType: z
                .enum(agentArtifactMediaTypes)
                .describe(
                  'The content type. Must agree with `kind`; consumers check this.',
                ),
            })
            .describe('The content, referenced by hash.'),
        }),
      )
      .min(1)
      .max(4)
      .describe('One to four alternatives of the artifact to compare.'),
    addresses: z
      .array(z.uuid())
      .max(50)
      .optional()
      .describe(
        'The envelope `id`s of the `artifact.comment` messages this version answers.',
      ),
  }),
});

export type AgentArtifact = z.infer<typeof agentArtifact.schema>;
