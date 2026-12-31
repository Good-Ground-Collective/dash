import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { DeliveryRelay } from '#src/services/delivery-relay/delivery-relay.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { FileMailboxWriter } from '#src/services/mailbox-writer/mailbox-writer.js';
import type { SubmissionVerdict } from '#src/services/tool-server/mailbox-submission/submission-verdict.js';
import { SubmissionVerdictWaiter } from '#src/services/tool-server/mailbox-submission/submission-verdict-waiter.js';

/** Sends what a tool call wrote for Dash through a session's mailbox. */
export interface MailboxSubmission {
  /**
   * Writes the envelope to the session's outbox and says what became of it. Only a failure of the
   * write itself is thrown: once the envelope is written, the agent must not send it again.
   */
  submit(props: {
    envelope: { id: string };
    sessionId: string;
    signal: AbortSignal | undefined;
  }): Promise<SubmissionVerdict>;
}

export const relayedMailboxSubmissionPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
  event: z
    .string()
    .min(1)
    .describe('The name a failure after the write is logged under.'),
  waitLimitMs: z
    .int()
    .nonnegative()
    .describe(
      "How long a submission waits for Dash's verdict before it is reported as queued.",
    ),
});

export type RelayedMailboxSubmissionProps = z.input<
  typeof relayedMailboxSubmissionPropsSchema
>;

/**
 * A `MailboxSubmission` that writes to the outbox, starts the relay and waits up to the limit for
 * Dash's verdict. The verdict is `queued` when nothing will deliver the message, when the wait ends
 * and when a step after the write fails, which is logged.
 */
export class RelayedMailboxSubmission implements MailboxSubmission {
  private readonly config: ToolServerConfig;
  private readonly log: HookLog;
  private readonly event: string;
  private readonly waitLimitMs: number;
  private readonly relay: DeliveryRelay;
  private readonly writer = new FileMailboxWriter();
  private readonly waiter = new SubmissionVerdictWaiter();

  constructor(props: RelayedMailboxSubmissionProps) {
    const valid = relayedMailboxSubmissionPropsSchema.parse(props);

    this.config = valid.config;
    this.log = valid.log;
    this.event = valid.event;
    this.waitLimitMs = valid.waitLimitMs;
    this.relay = new DeliveryRelay({
      config: valid.config.hooks,
      environment: valid.config.environment,
      log: valid.log,
      event: 'mcp-relay',
    });
  }

  async submit(props: {
    envelope: { id: string };
    sessionId: string;
    signal: AbortSignal | undefined;
  }): Promise<SubmissionVerdict> {
    const { envelope, sessionId, signal } = props;
    const mailbox = new SessionMailbox({
      root: this.config.hooks.mailboxRoot,
      sessionId,
    });
    const outboxFile = await this.writer.publish({ mailbox, envelope });

    try {
      if ((await this.relay.start()) !== undefined) {
        return { status: 'queued' };
      }

      return await this.waiter.wait({
        mailbox,
        messageId: envelope.id,
        outboxFile,
        timeoutMs: this.waitLimitMs,
        signal,
      });
    } catch (cause) {
      this.log.failure({ event: this.event, cause, now: new Date() });

      return { status: 'queued' };
    }
  }
}
