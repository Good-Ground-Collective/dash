import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

import { HooksConfig } from '#src/config/hooks-config.js';
import { PublishedArtifactError } from '#src/services/artifact-publisher/artifact-errors.js';
import {
  MailboxArtifactPublisher,
  type PublishedArtifact,
} from '#src/services/artifact-publisher/artifact-publisher.js';
import type { ArtifactRequest } from '#src/services/artifact-publisher/artifact-request.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';

/**
 * The publishing step of `dash-hooks artifact`: publishes the request and prints the published
 * artifact as JSON on stdout. A failure after the artifact was written, such as saving its
 * version's record or releasing the revision lock, is logged to `hooks.log` and noted on stderr,
 * and the JSON is printed all the same, because the artifact is out and publishing it again
 * would give the owner two. It never sets the exit code.
 */
export class ArtifactPublishing {
  static async run(props: {
    mailbox: SessionMailbox;
    sessionId: string;
    request: ArtifactRequest;
  }): Promise<PublishedArtifact> {
    const published = await ArtifactPublishing.publish(props);

    process.stdout.write(`${JSON.stringify(published)}\n`);
    return published;
  }

  /** Whether the failure reached `hooks.log`. */
  static logFailure(cause: unknown): boolean {
    try {
      new FileHookLog({
        logPath: HooksConfig.fromEnvironment().logPath,
      }).failure({ event: 'artifact', cause, now: new Date() });
    } catch {
      return false;
    }
    return true;
  }

  private static async publish(props: {
    mailbox: SessionMailbox;
    sessionId: string;
    request: ArtifactRequest;
  }): Promise<PublishedArtifact> {
    try {
      return await new MailboxArtifactPublisher().publish({
        ...props,
        now: new Date(),
      });
    } catch (cause) {
      if (!(cause instanceof PublishedArtifactError)) {
        throw cause;
      }

      ArtifactPublishing.logFailure(cause);
      process.stderr.write(
        `dash-hooks artifact: ${cause.message}${cause.recordSaved ? '' : ', so --artifact may not find that version'}\n`,
      );
      return cause.published;
    }
  }
}
