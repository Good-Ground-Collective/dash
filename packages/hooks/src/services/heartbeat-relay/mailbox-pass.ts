import { z } from 'zod';

import { RelayConfig } from '#src/config/relay-config.js';
import { MissionControlRefusedKeyError } from '#src/errors.js';
import type { AnswerPoller } from '#src/services/answer-poller/answer-poller.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { MailboxDelivery } from '#src/services/mailbox-delivery/mailbox-delivery.js';
import type { OpenQuestions } from '#src/services/open-questions/open-questions.js';
import type { StopPoller } from '#src/services/stop-poller/stop-poller.js';

const mailboxPassPropsSchema = z.object({
  relayConfig: z.instanceof(RelayConfig),
  delivery: z.custom<MailboxDelivery>(),
  answerPoller: z.custom<AnswerPoller>(),
  stopPoller: z.custom<StopPoller>(),
  openQuestions: z.custom<OpenQuestions>(),
  log: z.custom<HookLog>(),
  backoffMs: z
    .custom<(failures: number) => number>()
    .describe('The wait after the given number of failures in a row.'),
});

export type MailboxPassProps = z.input<typeof mailboxPassPropsSchema>;

/**
 * The relay's mailbox side: envelopes out, then the inbox (answers, artifact verdicts and comments) and
 * stop requests in when due. Both are fetched on the answers' cadence and backoff, every pass that is
 * due, whether or not a question is open, since an artifact published with no question still gets
 * verdicts and comments. A failure backs
 * this side off on its own schedule, so heartbeats keep their pace; a refused key still stops the
 * relay. Envelope and answer failures hold the idle exit (`failing`); a failing stops poll backs
 * off the same way but does not, since a pending stop never keeps an idle relay running.
 */
export class MailboxPass {
  private readonly props: z.output<typeof mailboxPassPropsSchema>;
  private failures = 0;
  private stopFailures = 0;
  private retryAt = 0;
  private answersDueAt = 0;

  constructor(props: MailboxPassProps) {
    this.props = mailboxPassPropsSchema.parse(props);
  }

  /** Whether envelopes or answers are failing, which keeps the relay from exiting idle. */
  get failing(): boolean {
    return this.failures > 0;
  }

  /** Whether a question is open, its answer unacknowledged or an artifact awaits its verdict, so the relay must keep running to poll for it. */
  hasOutstandingAnswers(): boolean {
    const { openQuestions } = this.props;
    return (
      openQuestions.size > 0 ||
      openQuestions.pendingAckSize > 0 ||
      openQuestions.awaitingVerdictSize > 0
    );
  }

  /** `true` when envelopes, answers or stops moved. */
  async run(): Promise<boolean> {
    if (Date.now() < this.retryAt) {
      return false;
    }

    try {
      const envelopes = await this.props.delivery.deliverAll();

      let inbound = false;
      if (Date.now() >= this.answersDueAt) {
        this.answersDueAt = Date.now() + this.props.relayConfig.answerPollMs;
        inbound = await this.props.answerPoller.pollOnce();
        inbound = (await this.pollStops()) || inbound;
      }

      this.failures = 0;
      return envelopes || inbound;
    } catch (cause) {
      this.failures = this.backOff(cause, this.failures);
      return false;
    }
  }

  private async pollStops(): Promise<boolean> {
    try {
      const delivered = await this.props.stopPoller.pollOnce();
      this.stopFailures = 0;
      return delivered;
    } catch (cause) {
      this.stopFailures = this.backOff(cause, this.stopFailures);
      return false;
    }
  }

  private backOff(cause: unknown, failures: number): number {
    if (cause instanceof MissionControlRefusedKeyError) {
      throw cause;
    }
    if (failures === 0) {
      this.props.log.failure({ event: 'relay', cause, now: new Date() });
    }
    this.retryAt = Date.now() + this.props.backoffMs(failures + 1);
    return failures + 1;
  }
}
