import { z } from 'zod';

import { RelayConfig } from '#src/config/relay-config.js';
import {
  MissionControlRefusedKeyError,
  MissionControlUnavailableError,
} from '#src/errors.js';
import {
  type MailboxResult,
  mailboxResultsSchema,
} from '#src/services/mission-control-mailbox/mailbox-result.js';

const errorIdentifierSchema = z.string().regex(/^\w{1,64}$/);

const missionControlMailboxPropsSchema = z.object({
  config: z.instanceof(RelayConfig),
  timeoutMs: z.int().positive().default(30_000),
});

export type MissionControlMailboxProps = z.input<
  typeof missionControlMailboxPropsSchema
>;

/** Sends batches of mailbox envelopes to Mission Control's mailbox route with the relay's key. */
export class MissionControlMailbox {
  private readonly config: RelayConfig;
  private readonly timeoutMs: number;

  constructor(props: MissionControlMailboxProps) {
    const valid = missionControlMailboxPropsSchema.parse(props);

    this.config = valid.config;
    this.timeoutMs = valid.timeoutMs;
  }

  /**
   * One result per envelope, in order. Throws `MissionControlRefusedKeyError` on a 401 or 403,
   * which retrying can't fix, and `MissionControlUnavailableError` for anything worth retrying.
   */
  async send(messages: unknown[]): Promise<MailboxResult[]> {
    const response = await this.post(messages);

    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw new MissionControlRefusedKeyError({ status: response.status });
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new MissionControlUnavailableError({
        detail: `it answered HTTP ${response.status}`,
      });
    }

    const parsed = mailboxResultsSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!parsed.success || parsed.data.results.length !== messages.length) {
      throw new MissionControlUnavailableError({
        detail: 'its answer did not have one result per envelope',
      });
    }
    return parsed.data.results;
  }

  private async post(messages: unknown[]): Promise<Response> {
    try {
      return await fetch(this.config.mailboxUrl, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.config.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ messages }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MissionControlUnavailableError({
        detail: MissionControlMailbox.describe(cause),
        cause,
      });
    }
  }

  /**
   * Built from the error's name and code only: `fetch` messages can quote the request, key included,
   * and the detail ends up in relay.log.
   */
  private static describe(cause: unknown): string {
    const name = errorIdentifierSchema.safeParse(
      cause instanceof Error ? cause.name : undefined,
    ).data;
    const code = errorIdentifierSchema.safeParse(
      cause instanceof Error &&
        cause.cause instanceof Error &&
        'code' in cause.cause
        ? cause.cause.code
        : undefined,
    ).data;
    const reason = [name, code].filter(Boolean).join(', ');
    return reason === ''
      ? 'the request failed'
      : `the request failed (${reason})`;
  }
}
