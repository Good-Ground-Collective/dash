import type { PublishArtifactOutput } from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

import type { PublishedArtifact } from '#src/services/artifact-publisher/artifact-publisher.js';
import type { UndeliveredReason } from '#src/services/delivery-relay/delivery-relay.js';
import { UndeliveredNotice } from '#src/services/delivery-relay/undelivered-notice.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import type {
  DecidedVerdict,
  RefusedVerdict,
} from '#src/services/verdict-waiter/verdict-outcome.js';
import { VerdictSentences } from '#src/services/verdict-waiter/verdict-sentences.js';

/** What a reply can say about the call it answers. */
export interface PublishArtifactReplyContext {
  published: PublishedArtifact;
  audience: string | undefined;
  hadAddresses: boolean;
  recordSaved: boolean;
}

/** The two places Dash's decision about a version can appear. */
export interface VerdictLocations {
  statusFile: string;
  refusalFile: string;
}

/** Why a version is reported as queued rather than accepted or refused. */
export type PublishArtifactQueuedWhy =
  | { kind: 'undelivered'; undelivered: Exclude<UndeliveredReason, undefined> }
  | {
      kind: 'no-verdict';
      limitMs: number;
      leftOutbox: boolean;
      unusableFiles: string[];
      verdictFiles: VerdictLocations;
    }
  | { kind: 'interrupted'; verdictFiles: VerdictLocations };

/**
 * The text `publish_artifact` returns. It says a version is accepted only when Dash accepted
 * that version. It also says what the agent cannot work out alone: whether the comments a
 * refused version answers were marked, a corrected version replaces every variant, and a verdict
 * that has not come yet will appear in a file this session can read.
 */
export class PublishArtifactReply {
  static decided(
    context: PublishArtifactReplyContext,
    outcome: DecidedVerdict,
  ): ToolReply<PublishArtifactOutput> {
    const { artifactId, version } = context.published;

    if (outcome.status === 'accepted') {
      const { url } = outcome.verdict;
      const accepted: PublishArtifactOutput = {
        artifactId,
        version,
        status: 'accepted',
      };
      if (url !== undefined) {
        accepted.url = url;
      }

      return ToolReplies.ok({
        text: PublishArtifactReply.acceptedText(context, url),
        output: accepted,
      });
    }

    const rejected: PublishArtifactOutput = {
      artifactId,
      version,
      status: 'rejected',
    };
    if (outcome.status === 'rejected') {
      rejected.problems = outcome.verdict.problems;
    }

    return ToolReplies.ok({
      text: PublishArtifactReply.refusedText(context, outcome),
      output: rejected,
    });
  }

  static locations(props: {
    mailbox: SessionMailbox;
    published: PublishedArtifact;
  }): VerdictLocations {
    const { mailbox, published } = props;

    return {
      statusFile: mailbox.statusFile(published.artifactId, published.version),
      refusalFile: mailbox.refusedArtifactFile(
        published.artifactId,
        published.version,
      ),
    };
  }

  static queued(
    context: PublishArtifactReplyContext,
    why: PublishArtifactQueuedWhy,
  ): ToolReply<PublishArtifactOutput> {
    const { artifactId, version } = context.published;

    return ToolReplies.ok({
      text: [
        PublishArtifactReply.queuedText(context, why),
        context.recordSaved
          ? undefined
          : 'This machine could not save the record of this version, so publishing a newer version of the artifact from this session may not find it (the details are in hooks.log).',
      ]
        .filter((line) => line !== undefined)
        .join('\n'),
      output: { artifactId, version, status: 'queued' },
    });
  }

  private static acceptedText(
    context: PublishArtifactReplyContext,
    url: string | undefined,
  ): string {
    const { artifactId, version } = context.published;
    const audience =
      context.audience === 'owner'
        ? 'It was published for the owner to look at.'
        : 'It was published for the record, not for the owner to look at.';

    return [
      ...VerdictSentences.accepted({
        artifactId,
        version,
        url,
        note: audience,
      }),
      `Refer to it as artifactId ${artifactId}, such as in the artifacts of ask_human. Only this session can publish a new version of it.`,
    ].join('\n');
  }

  private static refusedText(
    context: PublishArtifactReplyContext,
    outcome: RefusedVerdict,
  ): string {
    const { artifactId, version } = context.published;

    return VerdictSentences.refused({
      artifactId,
      version,
      outcome,
      republish: `publish a corrected version under the same artifact: call publish_artifact again with artifactId ${artifactId}`,
      addresses: context.hadAddresses ? 'addresses' : undefined,
    }).join('\n');
  }

  private static queuedText(
    context: PublishArtifactReplyContext,
    why: PublishArtifactQueuedWhy,
  ): string {
    const { artifactId, version } = context.published;
    const subject = `Artifact ${artifactId} version ${version}`;

    if (why.kind === 'undelivered') {
      return `${UndeliveredNotice.text({ subject, undelivered: why.undelivered })} It is queued, not accepted, and nobody can see it. This call did not wait, because no verdict can arrive until something delivers it.`;
    }

    return [
      why.kind === 'no-verdict'
        ? `${subject} is queued: Dash gave no verdict within ${why.limitMs / 1000} seconds, so it is not visible yet and may still be refused.`
        : `${subject} is queued: this call stopped before Dash decided, so it may or may not be visible yet, and may still be refused.`,
      'Do not tell the owner it is available, and do not publish it again as a new artifact, which would make a second copy.',
      why.kind === 'no-verdict'
        ? PublishArtifactReply.whereItIs(why.leftOutbox)
        : undefined,
      `Dash's verdict will appear in ${why.verdictFiles.statusFile}, where payload.state is accepted or rejected and problems says why, or a refusal in ${why.verdictFiles.refusalFile}. Read them when you need to know.`,
      why.kind === 'no-verdict' && why.unusableFiles.length > 0
        ? `These files exist for this version but are not a verdict for it, so they were ignored: ${why.unusableFiles.join(', ')}.`
        : undefined,
    ]
      .filter((line) => line !== undefined)
      .join('\n');
  }

  private static whereItIs(leftOutbox: boolean): string {
    return leftOutbox
      ? "It has left this machine's outbox, but Dash has not reported a verdict."
      : "It is still in this machine's outbox, waiting for the bench daemon or the relay to send it.";
  }
}
