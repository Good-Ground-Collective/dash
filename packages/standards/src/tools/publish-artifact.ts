import { z } from 'zod';

import {
  agentArtifact,
  agentArtifactAudience,
  agentArtifactKinds,
  agentArtifactVariant,
} from '#src/messages/agent/agent-artifact.js';
import {
  artifactPageUrl,
  artifactProblem,
} from '#src/messages/artifact-status.js';
import { ToolDefinition } from '#src/tools/tool-definition.js';

/** What happened to a published artifact: Dash accepted it, refused it, or has it queued and has not decided yet. */
export const publishArtifactStatuses = [
  'accepted',
  'rejected',
  'queued',
] as const;

const filePath = z
  .string()
  .min(1)
  .max(4096)
  .describe(
    'The path of the file to publish. A relative path is resolved against the working directory.',
  );

/** Hands Dash a file, or up to four alternatives of it, to show the owner. Dash works out each file's hash, size and media type, and the version number. */
export const publishArtifact = new ToolDefinition({
  name: 'publish_artifact',
  version: '1.0',
  input: agentArtifact.payload
    .pick({
      title: true,
      widths: true,
      links: true,
      addresses: true,
    })
    .extend({
      kind: z
        .enum(agentArtifactKinds)
        .describe(
          'What the artifact is: a web page, an image, a markdown note, a document or a diagram.',
        ),
      audience: agentArtifactAudience.describe(
        'Who the artifact is for. `owner` means it was made for the owner to look at; `record` means it is kept as evidence. Leave it out for `record`.',
      ),
      path: filePath
        .optional()
        .describe(
          'The one file to publish. A relative path is resolved against the working directory. Give either `path` or `variants`, not both; consumers check this.',
        ),
      variants: z
        .array(
          agentArtifactVariant
            .pick({ key: true, label: true, description: true })
            .extend({ path: filePath }),
        )
        .min(1)
        .max(4)
        .optional()
        .describe(
          'Up to four labelled alternatives to compare, each from its own file. Give either `path` or `variants`, not both. Keys are unique; consumers check this.',
        ),
      artifactId: z
        .uuid()
        .optional()
        .describe(
          'The artifact to revise. Leave it out to publish a new artifact. A revision replaces every variant, so repeat the ones to keep.',
        ),
    }),
  output: agentArtifact.payload
    .pick({ artifactId: true, version: true })
    .extend({
      status: z
        .enum(publishArtifactStatuses)
        .describe(
          '`accepted` when Dash took the version. `rejected` when it refused it and `problems` says why. `queued` when Dash has not decided yet, so the artifact is not visible and may still be refused.',
        ),
      problems: z
        .array(artifactProblem)
        .max(20)
        .optional()
        .describe(
          'Why Dash refused the version. Set when `status` is `rejected`.',
        ),
      url: artifactPageUrl,
    }),
});

export type PublishArtifactInput = z.input<typeof publishArtifact.input>;

export type PublishArtifactOutput = z.infer<typeof publishArtifact.output>;
