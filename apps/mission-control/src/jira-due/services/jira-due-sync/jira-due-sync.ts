import {
  type DueWorkReader,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { RateLimitPauseRepository } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import { JiraDueCredentialsUnreadableError } from '#src/jira-due/errors.ts';
import type { JiraDueTargetRepository } from '#src/jira-due/repositories/jira-due-targets/jira-due-target-repository.ts';
import type { JiraDueAttention } from '#src/jira-due/services/jira-due-attention/jira-due-attention.ts';

/** The most connections one scheduled run reads. The least recently tried go first, so all of them take turns. */
const maxConnectionsPerRun = 50;

/** Before any due date, so a read cut short with nothing kept resolves nothing. */
const resolvesNothing = '0000-01-01';

const statusSchema = z.object({ status: z.int() });

const jiraDueSyncPropsSchema = z.object({
  reader: z
    .custom<DueWorkReader>()
    .nullable()
    .describe('Null when no integration reads due work, so nothing is read.'),
  vault: z
    .custom<Pick<JiraSiteVault, 'open'>>()
    .nullable()
    .describe('Null when Jira tokens are off, so no site can be read.'),
  targets: z.custom<JiraDueTargetRepository>(),
  pauses: z
    .custom<RateLimitPauseRepository>()
    .describe(
      'The pause a rate limit puts on a connection, shared with every other read made with its Jira credential.',
    ),
  attention: z.custom<JiraDueAttention>(),
});

export type JiraDueSyncOutcome =
  { status: 'synced' | 'skipped' } | { status: 'failed'; error: string };

export interface JiraDueSync {
  /** The connections to read now, least recently tried first, at most 50. */
  dueConnectionIds(): Promise<string[]>;
  /** Reads the connection unless it is paused until Jira's budget is back, whichever read hit the limit, in which case the outcome is `skipped`. A failed or rate-limited read changes nothing Dash has raised. */
  syncConnection(props: { connectionId: string }): Promise<JiraDueSyncOutcome>;
}

/**
 * Keeps each Jira connection's issues that are assigned to its owner and due by the end of the
 * week in step with Needs you. It reads with the site's stored credentials, hands the result
 * to `JiraDueAttention` as the whole truth about what is due, and records how the attempt went
 * on the connection. A failed read keeps what is raised; a rate-limited one also pauses every read of the
 * connection until Jira's `Retry-After` has passed.
 */
export class TrackedJiraDueSync implements JiraDueSync {
  private readonly reader: DueWorkReader | null;
  private readonly vault: Pick<JiraSiteVault, 'open'> | null;
  private readonly targets: JiraDueTargetRepository;
  private readonly pauses: RateLimitPauseRepository;
  private readonly attention: JiraDueAttention;

  constructor(props: z.input<typeof jiraDueSyncPropsSchema>) {
    const parsed = jiraDueSyncPropsSchema.parse(props);
    this.reader = parsed.reader;
    this.vault = parsed.vault;
    this.targets = parsed.targets;
    this.pauses = parsed.pauses;
    this.attention = parsed.attention;
  }

  async dueConnectionIds(): Promise<string[]> {
    if (this.reader === null || this.vault === null) {
      return [];
    }
    const targets = await this.targets.targets({
      limit: maxConnectionsPerRun,
    });
    return targets.map(({ connectionId }) => connectionId);
  }

  async syncConnection(props: {
    connectionId: string;
  }): Promise<JiraDueSyncOutcome> {
    const { reader, vault } = this;
    const [target] = await this.targets.targets({
      connectionId: props.connectionId,
      limit: 1,
    });
    if (reader === null || vault === null || target === undefined) {
      return { status: 'skipped' };
    }

    const attemptedAt = new Date();
    const pausedUntil = await this.pauses.pausedUntil({
      connectionId: target.connectionId,
    });
    if (pausedUntil !== null && pausedUntil > attemptedAt) {
      return { status: 'skipped' };
    }

    try {
      const credentials = await vault.open({
        connectionId: target.connectionId,
      });
      if (credentials === null) {
        throw new JiraDueCredentialsUnreadableError({
          connectionId: target.connectionId,
        });
      }

      const work = await reader.read(credentials);
      await this.attention.replace({
        userId: target.connectedBy,
        connectionId: target.connectionId,
        issues: work.items,
        resolveDueBefore: work.truncated
          ? (work.items.at(-1)?.dueDate ?? resolvesNothing)
          : null,
      });
      await this.targets.recordSuccess({
        connectionId: target.connectionId,
        attemptedAt,
        truncated: work.truncated,
      });
      return { status: 'synced' };
    } catch (thrown) {
      return this.recordFailed({
        connectionId: target.connectionId,
        error:
          thrown instanceof Error
            ? thrown
            : new Error('A non-error was thrown'),
        attemptedAt,
      });
    }
  }

  private async recordFailed(props: {
    connectionId: string;
    error: Error;
    attemptedAt: Date;
  }): Promise<JiraDueSyncOutcome> {
    const { error } = props;
    if (error instanceof TrackerRateLimitedError) {
      await this.pauses.pause({
        connectionId: props.connectionId,
        until: error.resetAt,
      });
    }
    await this.targets.recordFailure({
      connectionId: props.connectionId,
      attemptedAt: props.attemptedAt,
      error: TrackedJiraDueSync.describe(error),
    });
    return { status: 'failed', error: `${error.name}: ${error.message}` };
  }

  /** What Dash records about a failed read. Only Dash's own wording passes through; a provider's error could carry request details. */
  private static describe(error: Error): string {
    if (error instanceof JiraDueCredentialsUnreadableError) {
      return 'Dash can’t read this Jira site’s stored token any more; add the site again in Settings.';
    }
    if (error instanceof TrackerRateLimitedError) {
      return `Jira’s rate limit for this connection is used up; Dash reads again after ${error.resetAt.toISOString().slice(11, 16)} UTC.`;
    }
    const status = statusSchema.safeParse(error);
    if (
      status.success &&
      (status.data.status === 401 || status.data.status === 403)
    ) {
      return 'Jira refused the stored credentials; add the site again in Settings.';
    }
    return status.success
      ? `Jira answered ${String(status.data.status)}. Dash tries again at the next sync.`
      : 'Reading Jira failed. Dash tries again at the next sync.';
  }
}
