import type { AgentArtifact } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import type { PublishArtifactReplyContext } from '#src/services/tool-server/publish-artifact/publish-artifact-reply.js';

const publishArtifactFixturesPropsSchema = z.object({
  scratch: z.instanceof(ToolServerScratch),
});

export type PublishArtifactFixturesProps = z.input<
  typeof publishArtifactFixturesPropsSchema
>;

/**
 * The call a `publish_artifact` test makes and the reply context, status file and refusal record
 * it expects, for the session `VerdictFiles.SESSION` in one scratch folder.
 */
export class PublishArtifactFixtures {
  private readonly scratch: ToolServerScratch;

  constructor(props: PublishArtifactFixturesProps) {
    const valid = publishArtifactFixturesPropsSchema.parse(props);

    this.scratch = valid.scratch;
  }

  async call(extra: { agentId?: string; addresses?: string[] } = {}) {
    return {
      title: 'Layout',
      kind: 'html',
      widths: ['compact'],
      path: await this.scratch.page('a.html'),
      ...extra,
    };
  }

  contextOf(
    artifact: AgentArtifact,
    overrides: Partial<PublishArtifactReplyContext> = {},
  ): PublishArtifactReplyContext {
    return {
      published: {
        artifactId: artifact.payload.artifactId,
        version: artifact.payload.version,
        envelopeId: artifact.id,
        variants: artifact.payload.variants.map(({ key, content }) => ({
          key,
          sha256: content.sha256,
        })),
      },
      audience: undefined,
      hadAddresses: false,
      recordSaved: true,
      ...overrides,
    };
  }

  verdictFilesOf(artifact: AgentArtifact) {
    const mailbox = this.scratch.mailbox(VerdictFiles.SESSION);
    const { artifactId, version } = artifact.payload;

    return {
      statusFile: mailbox.statusFile(artifactId, version),
      refusalFile: mailbox.refusedArtifactFile(artifactId, version),
    };
  }
}
