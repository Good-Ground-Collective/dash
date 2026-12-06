import {
  type AgentStop,
  agentStop,
  type MissionStatus,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { RelayConfig } from '#src/config/relay-config.js';
import {
  MailboxRequestTooLargeError,
  MissionControlRefusedKeyError,
  MissionControlUnavailableError,
} from '#src/errors.js';
import type { ApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import {
  type AnswerAcknowledgement,
  answerAcknowledgementSchema,
  type PendingAnswer,
  pendingAnswersSchema,
} from '#src/services/mission-control-mailbox/answer-exchange.js';
import {
  type PresenceReading,
  type PresenceState,
  presenceSchema,
} from '#src/services/mission-control-mailbox/presence-reading.js';
import {
  type MailboxResult,
  mailboxResultsSchema,
} from '#src/services/mission-control-mailbox/mailbox-result.js';

const pendingStopsSchema = z.object({ stops: z.array(agentStop.schema) });

const stopAcknowledgementSchema = z.object({
  delivered: z.array(z.string()),
  ignoredIds: z.array(z.string()),
});

const errorIdentifierSchema = z.string().regex(/^\w{1,64}$/);

const missionControlMailboxPropsSchema = z.object({
  config: z.instanceof(RelayConfig),
  resolver: z
    .custom<ApiBaseResolver>()
    .optional()
    .describe(
      'Asked where Mission Control is after a request fails to connect, so a relay running when it moves keeps sending.',
    ),
  timeoutMs: z.int().positive().default(30_000),
});

/** Which acknowledged stops Mission Control marked delivered now, and which it had already marked. */
export type StopAcknowledgement = z.output<typeof stopAcknowledgementSchema>;

export type MissionControlMailboxProps = z.input<
  typeof missionControlMailboxPropsSchema
>;

/** Talks to Mission Control's mailbox, answers and presence routes with the relay's key. */
export class MissionControlMailbox {
  private config: RelayConfig;
  private readonly resolver: ApiBaseResolver | undefined;
  private readonly timeoutMs: number;

  constructor(props: MissionControlMailboxProps) {
    const valid = missionControlMailboxPropsSchema.parse(props);

    this.config = valid.config;
    this.resolver = valid.resolver;
    this.timeoutMs = valid.timeoutMs;
  }

  /**
   * One result per envelope, in order. Throws `MissionControlRefusedKeyError` on a 401 or 403,
   * which retrying can't fix, `MailboxRequestTooLargeError` on a 413, and `MissionControlUnavailableError`
   * for anything worth retrying.
   */
  async send(messages: unknown[]): Promise<MailboxResult[]> {
    const response = await this.request(this.config.mailboxUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages }),
    });
    if (response.status === 413) {
      await response.body?.cancel();
      throw new MailboxRequestTooLargeError();
    }
    await MissionControlMailbox.requireOk(response);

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

  /**
   * Reports one `mission.status` envelope. Fails as `send` does, for any answer but a 2xx. When
   * `signal` aborts, the request stops and the abort is not taken as a sign Mission Control moved.
   */
  async sendMissionStatus(
    envelope: MissionStatus,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await this.request(
      this.config.missionsUrl,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(envelope),
      },
      signal,
    );
    await MissionControlMailbox.requireOk(response);
    await response.body?.cancel();
  }

  /**
   * The answers waiting for this reporter, oldest first and at most 100, each checked against the
   * standards `agent.answer` schema. Fetching marks nothing; only `ackAnswers` does. Fails as `send` does.
   */
  async fetchAnswers(): Promise<PendingAnswer[]> {
    const response = await this.request(this.config.answersUrl, {
      method: 'GET',
    });
    await MissionControlMailbox.requireOk(response);

    const parsed = pendingAnswersSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!parsed.success) {
      throw new MissionControlUnavailableError({
        detail: 'its answer did not list the pending answers',
      });
    }
    return parsed.data.answers;
  }

  /** Tells Mission Control these answers are in their inboxes, 1 to 100 question IDs. Acknowledging twice is not an error. */
  async ackAnswers(questionIds: string[]): Promise<AnswerAcknowledgement> {
    const response = await this.request(this.config.answersAckUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ questionIds }),
    });
    await MissionControlMailbox.requireOk(response);

    const parsed = answerAcknowledgementSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!parsed.success) {
      throw new MissionControlUnavailableError({
        detail: 'its answer did not say which answers it delivered',
      });
    }
    return parsed.data;
  }

  /**
   * The stop requests waiting for this reporter, oldest first and at most 100, each checked against
   * the standards `agent.stop` schema. Fetching marks nothing; only `ackStops` does. Fails as `send` does.
   */
  async fetchStops(): Promise<AgentStop[]> {
    const response = await this.request(this.config.stopsUrl, {
      method: 'GET',
    });
    await MissionControlMailbox.requireOk(response);

    const parsed = pendingStopsSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!parsed.success) {
      throw new MissionControlUnavailableError({
        detail: 'its answer did not list the pending stop requests',
      });
    }
    return parsed.data.stops;
  }

  /** Tells Mission Control these stops are in their inboxes, 1 to 100 envelope IDs. Acknowledging twice is not an error. */
  async ackStops(stopIds: string[]): Promise<StopAcknowledgement> {
    const response = await this.request(this.config.stopsAckUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stopIds }),
    });
    await MissionControlMailbox.requireOk(response);

    const parsed = stopAcknowledgementSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!parsed.success) {
      throw new MissionControlUnavailableError({
        detail: 'its answer did not say which stop requests it delivered',
      });
    }
    return parsed.data;
  }

  /** The owner's "I'm away" flag; `unchanged` when `etag` is still current. Fails as `send` does. */
  async fetchPresence(etag: string | undefined): Promise<PresenceReading> {
    const response = await this.request(this.config.presenceUrl, {
      method: 'GET',
      headers: etag === undefined ? {} : { 'if-none-match': etag },
    });
    if (response.status === 304) {
      await response.body?.cancel();
      return { status: 'unchanged' };
    }
    await MissionControlMailbox.requireOk(response);

    const parsed = presenceSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!parsed.success) {
      throw new MissionControlUnavailableError({
        detail: 'its answer did not say whether the owner is away',
      });
    }
    return {
      status: 'changed',
      ...parsed.data,
      etag: response.headers.get('etag') ?? undefined,
    };
  }

  /** Sets the owner's "I'm away" flag and returns what Mission Control now holds. Fails as `send` does. */
  async setPresence(away: boolean): Promise<PresenceState> {
    const response = await this.request(this.config.presenceUrl, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ away }),
    });
    await MissionControlMailbox.requireOk(response);

    const parsed = presenceSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!parsed.success) {
      throw new MissionControlUnavailableError({
        detail: 'its answer did not say whether the owner is away',
      });
    }
    return parsed.data;
  }

  private async request(
    url: string,
    init: { method: string; headers?: Record<string, string>; body?: string },
    cancellation?: AbortSignal,
  ): Promise<Response> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    try {
      return await fetch(url, {
        ...init,
        headers: {
          authorization: `Bearer ${this.config.apiKey}`,
          ...init.headers,
        },
        signal:
          cancellation === undefined
            ? timeout
            : AbortSignal.any([timeout, cancellation]),
      });
    } catch (cause) {
      if (cancellation?.aborted !== true) {
        this.config =
          (await this.resolver?.resolveConfig(this.config)) ?? this.config;
      }
      throw new MissionControlUnavailableError({
        detail: MissionControlMailbox.describe(cause),
        cause,
      });
    }
  }

  private static async requireOk(response: Response): Promise<void> {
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
