import { publishArtifact } from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import {
  ArtifactContentError,
  InvalidArtifactEnvelopeError,
  PublishedArtifactError,
  UnknownArtifactError,
} from '#src/services/artifact-publisher/artifact-errors.js';
import {
  MailboxArtifactPublisher,
  type PublishedArtifact,
} from '#src/services/artifact-publisher/artifact-publisher.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { AgentLinkFiller } from '#src/services/tool-server/agent-link-filler.js';
import { ArtifactSourceFolders } from '#src/services/tool-server/publish-artifact/artifact-source-folders.js';
import type { PublishArtifactCall } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactProblems } from '#src/services/tool-server/publish-artifact/publish-artifact-problems.js';
import { PublishArtifactRequest } from '#src/services/tool-server/publish-artifact/publish-artifact-request.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import { OutsideArtifactFoldersError } from '#src/services/tool-server/tool-server-errors.js';

const publishArtifactWriterPropsSchema = z.object({
  links: z.instanceof(AgentLinkFiller),
  folders: z.instanceof(ArtifactSourceFolders),
  log: z.custom<HookLog>(),
});

export type PublishArtifactWriterProps = z.input<
  typeof publishArtifactWriterPropsSchema
>;

/** What writing a call's artifact came to: the published artifact, or the reply that refuses the call. */
export type ArtifactWritten =
  | { published: PublishedArtifact; recordSaved: boolean }
  | { refusal: ToolReply<never> };

/**
 * Writes the artifact of a `publish_artifact` call the way `dash-hooks artifact` does. A problem
 * the publisher finds in the files, the envelope or the artifact being revised comes back as the
 * reply that refuses the call, with nothing written. A failure after the write, such as saving the
 * version's record or releasing the revision lock, is logged and comes back as the published
 * artifact, because the artifact is out and the agent must not publish it again.
 */
export class PublishArtifactWriter {
  private readonly links: AgentLinkFiller;
  private readonly folders: ArtifactSourceFolders;
  private readonly log: HookLog;
  private readonly publisher = new MailboxArtifactPublisher();

  constructor(props: PublishArtifactWriterProps) {
    const valid = publishArtifactWriterPropsSchema.parse(props);

    this.links = valid.links;
    this.folders = valid.folders;
    this.log = valid.log;
  }

  async write(props: {
    call: PublishArtifactCall;
    mailbox: SessionMailbox;
    sessionId: string;
  }): Promise<ArtifactWritten> {
    const { call, mailbox, sessionId } = props;
    const links = await this.links.fill({
      sessionId,
      cwd: call.cwd,
      given: call.links,
    });

    try {
      const published = await this.publisher.publish({
        mailbox,
        sessionId,
        request: await PublishArtifactRequest.from({
          call,
          links,
          allowance: this.folders.forWorkingFolder(call.cwd),
        }),
        now: new Date(),
      });

      return { published, recordSaved: true };
    } catch (cause) {
      return this.settle(cause);
    }
  }

  private settle(cause: unknown): ArtifactWritten {
    if (cause instanceof PublishedArtifactError) {
      this.log.failure({
        event: publishArtifact.name,
        cause,
        now: new Date(),
      });
      return { published: cause.published, recordSaved: cause.recordSaved };
    }
    if (cause instanceof UnknownArtifactError) {
      return PublishArtifactWriter.refusing(
        PublishArtifactProblems.unknownArtifact(cause.artifactId),
      );
    }
    if (
      cause instanceof ArtifactContentError ||
      cause instanceof InvalidArtifactEnvelopeError ||
      cause instanceof OutsideArtifactFoldersError
    ) {
      return PublishArtifactWriter.refusing({
        path: '',
        message: cause.message,
      });
    }
    throw cause;
  }

  private static refusing(problem: {
    path: string;
    message: string;
  }): ArtifactWritten {
    return {
      refusal: ToolReplies.refusal({
        tool: publishArtifact.name,
        problems: [problem],
      }),
    };
  }
}
