import {
  type GuestMentionReader,
  GuestTokenRejectedError,
  type Mention,
  type SiteMentionReader,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { RateLimitPauseRepository } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';
import {
  maxMentionAgeMilliseconds,
  mentionReadOverlapMilliseconds,
} from '#src/mentions/definitions/mention-window/mention-window.ts';
import { MentionCredentialsUnreadableError } from '#src/mentions/errors.ts';
import type { MentionSyncRepository } from '#src/mentions/repositories/mention-sync/mention-sync-repository.ts';
import type { MentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';

/** The most connections one scheduled run reads. The least recently tried go first, so all of them take turns. */
const maxConnectionsPerRun = 50;

const statusSchema = z.object({ status: z.int() });

const trackedMentionSyncPropsSchema = z.object({
  githubReader: z
    .custom<GuestMentionReader>()
    .nullable()
    .describe('Null when no integration reads GitHub mentions.'),
  githubVault: z
    .custom<Pick<GithubGuestVault, 'open'>>()
    .nullable()
    .describe('Null when GitHub guest tokens are off, so none can be read.'),
  jiraReader: z
    .custom<SiteMentionReader>()
    .nullable()
    .describe('Null when no integration reads Jira mentions.'),
  jiraVault: z
    .custom<Pick<JiraSiteVault, 'open'>>()
    .nullable()
    .describe('Null when Jira tokens are off, so no site can be read.'),
  targets: z.custom<MentionSyncRepository>(),
  pauses: z
    .custom<RateLimitPauseRepository>()
    .describe(
      'The pause a rate limit puts on a connection, shared with every other read made with its credential.',
    ),
  collection: z.custom<MentionCollection>(),
});

export type MentionSyncOutcome =
  { status: 'synced' | 'skipped' } | { status: 'failed'; error: string };

export interface MentionSync {
  /** The connections to read now, least recently tried first, at most 50. */
  dueConnectionIds(): Promise<string[]>;
  /** Reads the connection unless it is paused until the provider's budget is back, whichever read hit the limit, in which case the outcome is `skipped`. A failed read keeps what was collected and is read again from the same moment. */
  syncConnection(props: { connectionId: string }): Promise<MentionSyncOutcome>;
}

/**
 * Collects the mentions of each guest connection's owner: GitHub organizations read with the
 * owner's token, and Jira sites read with their email and API token. Each read covers what
 * changed since the last successful one, and never reaches back more than seven days. It
 * records how the attempt went on the connection, and a rate-limited read pauses every read of
 * the connection until the provider's `Retry-After` has passed.
 */
export class TrackedMentionSync implements MentionSync {
  private readonly githubReader: GuestMentionReader | null;
  private readonly githubVault: Pick<GithubGuestVault, 'open'> | null;
  private readonly jiraReader: SiteMentionReader | null;
  private readonly jiraVault: Pick<JiraSiteVault, 'open'> | null;
  private readonly targets: MentionSyncRepository;
  private readonly pauses: RateLimitPauseRepository;
  private readonly collection: MentionCollection;

  constructor(props: z.input<typeof trackedMentionSyncPropsSchema>) {
    const parsed = trackedMentionSyncPropsSchema.parse(props);
    this.githubReader = parsed.githubReader;
    this.githubVault = parsed.githubVault;
    this.jiraReader = parsed.jiraReader;
    this.jiraVault = parsed.jiraVault;
    this.targets = parsed.targets;
    this.pauses = parsed.pauses;
    this.collection = parsed.collection;
  }

  async dueConnectionIds(): Promise<string[]> {
    const targets = await this.targets.targets({
      limit: maxConnectionsPerRun,
    });
    return targets
      .filter((target) => this.reads(target))
      .map(({ connectionId }) => connectionId);
  }

  async syncConnection(props: {
    connectionId: string;
  }): Promise<MentionSyncOutcome> {
    const [target] = await this.targets.targets({
      connectionId: props.connectionId,
      limit: 1,
    });
    if (target === undefined || !this.reads(target)) {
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
      const read = await this.read({
        target,
        since: TrackedMentionSync.since({ target, now: attemptedAt }),
      });
      await this.collection.collect({
        recipient: {
          userId: target.connectedBy,
          connectionId: target.connectionId,
          handle: target.handle,
        },
        mentions: read.mentions,
        now: attemptedAt,
      });
      await this.targets.recordSuccess({
        connectionId: target.connectionId,
        attemptedAt,
        truncated: read.truncated,
      });
      return { status: 'synced' };
    } catch (thrown) {
      return this.recordFailed({
        target,
        error:
          thrown instanceof Error
            ? thrown
            : new Error('A non-error was thrown'),
        attemptedAt,
      });
    }
  }

  private reads(target: MentionTarget): boolean {
    return target.provider === 'github'
      ? this.githubReader !== null && this.githubVault !== null
      : this.jiraReader !== null && this.jiraVault !== null;
  }

  private async read(props: {
    target: MentionTarget;
    since: Date;
  }): Promise<{ mentions: Mention[]; truncated: boolean }> {
    const { target } = props;
    const since = props.since.toISOString();
    const unreadable = new MentionCredentialsUnreadableError({
      connectionId: target.connectionId,
    });

    if (target.provider === 'github') {
      const opened = await this.githubVault?.open({
        connectionId: target.connectionId,
      });
      if (
        opened === null ||
        opened === undefined ||
        this.githubReader === null
      ) {
        throw unreadable;
      }
      return this.githubReader.read({
        connectionId: target.connectionId,
        organization: opened.organization,
        token: opened.token,
        since,
      });
    }

    const credentials = await this.jiraVault?.open({
      connectionId: target.connectionId,
    });
    if (
      credentials === null ||
      credentials === undefined ||
      this.jiraReader === null
    ) {
      throw unreadable;
    }
    return this.jiraReader.read({
      ...credentials,
      accountId: target.handle,
      since,
    });
  }

  private async recordFailed(props: {
    target: MentionTarget;
    error: Error;
    attemptedAt: Date;
  }): Promise<MentionSyncOutcome> {
    const { error, target } = props;
    if (error instanceof TrackerRateLimitedError) {
      await this.pauses.pause({
        connectionId: target.connectionId,
        until: error.resetAt,
      });
    }
    await this.targets.recordFailure({
      connectionId: target.connectionId,
      attemptedAt: props.attemptedAt,
      error: TrackedMentionSync.describe({ error, provider: target.provider }),
    });
    return { status: 'failed', error: `${error.name}: ${error.message}` };
  }

  /** From just before the last read finished, so nothing written while it ran is missed, and never from more than seven days ago. */
  private static since(props: { target: MentionTarget; now: Date }): Date {
    const floor = props.now.getTime() - maxMentionAgeMilliseconds;
    const last = props.target.lastSyncedAt;
    return new Date(
      last === null
        ? floor
        : Math.max(floor, last.getTime() - mentionReadOverlapMilliseconds),
    );
  }

  /** What Dash records about a failed read. Only Dash's own wording passes through; a provider's error could carry request details. */
  private static describe(props: {
    error: Error;
    provider: 'github' | 'jira';
  }): string {
    const { error } = props;
    const provider = props.provider === 'github' ? 'GitHub' : 'Jira';
    if (error instanceof MentionCredentialsUnreadableError) {
      return `Dash can’t read this ${provider} connection’s stored token any more; add it again in Settings.`;
    }
    if (error instanceof TrackerRateLimitedError) {
      return `${provider}’s rate limit for this connection is used up; Dash reads again after ${error.resetAt.toISOString().slice(11, 16)} UTC.`;
    }
    if (error instanceof GuestTokenRejectedError) {
      return 'GitHub refused the stored token; add the organization again in Settings.';
    }
    const status = statusSchema.safeParse(error);
    if (
      status.success &&
      (status.data.status === 401 || status.data.status === 403)
    ) {
      return `${provider} refused the stored credentials; add the connection again in Settings.`;
    }
    return status.success
      ? `${provider} answered ${String(status.data.status)}. Dash tries again at the next sync.`
      : `Reading ${provider} failed. Dash tries again at the next sync.`;
  }
}
