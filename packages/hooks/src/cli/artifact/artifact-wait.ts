import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { ArtifactWaitConfig } from '#src/config/artifact-wait-config.js';
import { DeliveryRelay } from '#src/services/delivery-relay/delivery-relay.js';
import { UndeliveredNotice } from '#src/services/delivery-relay/undelivered-notice.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { VerdictFileRemoval } from '#src/services/verdict-waiter/verdict-file-removal.js';
import type { DecidedVerdict } from '#src/services/verdict-waiter/verdict-outcome.js';
import { VerdictSentences } from '#src/services/verdict-waiter/verdict-sentences.js';
import { MailboxVerdictWaiter } from '#src/services/verdict-waiter/verdict-waiter.js';

const publishedArtifactSchema = z.object({
  artifactId: z.uuid(),
  version: z.int().positive(),
});

const artifactWaitPropsSchema = z.object({
  config: z.instanceof(ArtifactWaitConfig),
  mailbox: z.instanceof(SessionMailbox),
  sessionId: z.string().min(1),
  published: publishedArtifactSchema,
  hadAddresses: z.boolean(),
  limitMs: z
    .int()
    .positive()
    .default(MailboxVerdictWaiter.LIMIT_MS)
    .describe('How long to wait for the verdict before giving up.'),
});

export type ArtifactWaitProps = z.input<typeof artifactWaitPropsSchema>;

/**
 * The `--wait` half of `dash-hooks artifact`: once the artifact is written, starts the relay, as
 * the hook that usually does it has already run, and waits for Dash's verdict on that version.
 * It prints what happened after the JSON the command printed on publishing, and its exit code
 * tells the outcomes apart, with the meanings `dash-hooks await` gives them: 0 accepted, 2 no
 * verdict in time or nothing here will deliver the artifact, 5 Dash refused the version, 1 the
 * wait failed. The artifact is written in every case. An inbox verdict is removed once its text
 * is printed; a refusal record is owned by the forwarder, so it is left in place.
 */
export class ArtifactWait {
  static readonly EXIT_ACCEPTED = 0;
  static readonly EXIT_FAILED = 1;
  static readonly EXIT_NO_VERDICT = 2;
  static readonly EXIT_REFUSED = 5;

  static async run(props: ArtifactWaitProps): Promise<number> {
    const valid = artifactWaitPropsSchema.parse(props);
    const { artifactId, version } = valid.published;
    const log = new FileHookLog({ logPath: valid.config.hooks.logPath });

    try {
      const undelivered = await new DeliveryRelay({
        config: valid.config.hooks,
        environment: valid.config.environment,
        log,
        event: 'artifact',
      }).start();

      if (undelivered !== undefined) {
        process.stdout.write(
          `${UndeliveredNotice.text({ subject: `Version ${version} of artifact ${artifactId}`, undelivered })} It is queued, not accepted, and nobody can see it. Nothing was waited for, because no verdict can arrive until something delivers it.\n`,
        );
        return ArtifactWait.EXIT_NO_VERDICT;
      }

      return await ArtifactWait.waitFor({ ...valid, log });
    } catch (cause) {
      log.failure({ event: 'artifact', cause, now: new Date() });
      process.stderr.write(
        `Version ${version} of artifact ${artifactId} was written and is queued, but waiting for Dash's verdict failed; details are in hooks.log. It may or may not be visible yet. Do not publish it again as a new artifact.\n`,
      );
      return ArtifactWait.EXIT_FAILED;
    }
  }

  private static async waitFor(
    props: z.output<typeof artifactWaitPropsSchema> & { log: FileHookLog },
  ): Promise<number> {
    const { mailbox, sessionId, published, limitMs } = props;
    const { artifactId, version } = published;
    const outcome = await new MailboxVerdictWaiter().wait({
      mailbox,
      sessionId,
      artifactId,
      version,
      timeoutMs: limitMs,
    });

    if (outcome.status === 'timed-out' || outcome.status === 'cancelled') {
      process.stdout.write(
        `No verdict from Dash within ${limitMs / 1000} seconds. Version ${version} of artifact ${artifactId} is queued: it is not visible yet and may still be refused. Do not publish it again as a new artifact. The verdict will appear in ${mailbox.statusFile(artifactId, version)}, or a refusal in ${mailbox.refusedArtifactFile(artifactId, version)}.\n`,
      );
      return ArtifactWait.EXIT_NO_VERDICT;
    }

    process.stdout.write(`${ArtifactWait.text(props, outcome)}\n`);
    await new VerdictFileRemoval({
      log: props.log,
      event: 'artifact',
    }).afterReading(outcome);

    return outcome.status === 'accepted'
      ? ArtifactWait.EXIT_ACCEPTED
      : ArtifactWait.EXIT_REFUSED;
  }

  private static text(
    props: z.output<typeof artifactWaitPropsSchema>,
    outcome: DecidedVerdict,
  ): string {
    const { artifactId, version } = props.published;

    if (outcome.status === 'accepted') {
      return VerdictSentences.accepted({
        artifactId,
        version,
        url: outcome.verdict.url,
      }).join('\n');
    }

    return VerdictSentences.refused({
      artifactId,
      version,
      outcome,
      republish: `publish a corrected version with --artifact ${artifactId}`,
      addresses: props.hadAddresses ? '--addresses' : undefined,
    }).join('\n');
  }
}
