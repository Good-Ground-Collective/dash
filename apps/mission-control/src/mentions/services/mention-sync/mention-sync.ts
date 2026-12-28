import {
  type GuestMentionReader,
  type Mention,
  type SiteMentionReader,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { RateLimitPauseRepository } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { MentionSyncOutcome } from '#src/mentions/contracts/mention-sync-outcome.ts';
import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';
import { MentionSyncFailures } from '#src/mentions/definitions/mention-sync-failures/mention-sync-failures.ts';
import {
  maxMentionAgeMilliseconds,
  mentionReadOverlapMilliseconds,
} from '#src/mentions/definitions/mention-window/mention-window.ts';
import { MentionCredentialsUnreadableError } from '#src/mentions/errors.ts';
import type { MentionSyncRepository } from '#src/mentions/repositories/mention-sync/mention-sync-repository.ts';
import type { MentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';

interface ReadMentions {
  mentions: Mention[];
  truncated: boolean;
  resumeFrom: string | null;
}

/** What one read covers: comments written since `since` are kept, and issues are searched from `updatedFrom` when a cut-short read is being continued, else from `since`. */
interface ReadWindow {
  since: Date;
  updatedFrom: Date | null;
}

/** The most connections one scheduled run reads. The least recently tried go first, so all of them take turns. */
const maxConnectionsPerRun = 50;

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

export interface MentionSync {
  /** The connections to read now, least recently tried first, at most 50. */
  dueConnectionIds(): Promise<string[]>;
  /** Reads the connection unless its owner is no longer a member of its workspace, or it is paused until the provider's budget is back, whichever read hit the limit, in which case the outcome is `skipped`. A failed read keeps what was collected and is read again from the same moment. A read cut short by more than one read looks at continues from where it stopped. */
  syncConnection(props: { connectionId: string }): Promise<MentionSyncOutcome>;
}

/**
 * Collects the mentions of each guest connection's owner while they are a member of its
 * workspace: GitHub organizations read with the owner's token, and Jira sites read with their
 * email and API token. Each read covers what changed since the last successful one, and never
 * reaches back more than seven days. It records how the attempt went on the connection, and a
 * rate-limited read pauses every read of the connection until the provider's `Retry-After` has
 * passed.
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
    const providers = this.readableProviders();
    if (providers.length === 0) {
      return [];
    }
    const targets = await this.targets.targets({
      providers,
      limit: maxConnectionsPerRun,
    });
    return targets.map(({ connectionId }) => connectionId);
  }

  async syncConnection(props: {
    connectionId: string;
  }): Promise<MentionSyncOutcome> {
    const [target] = await this.targets.targets({
      connectionId: props.connectionId,
      providers: this.readableProviders(),
      limit: 1,
    });
    if (target === undefined) {
      return { status: 'skipped' };
    }

    const attemptedAt = new Date();
    const pausedUntil = await this.pauses.pausedUntil({
      connectionId: target.connectionId,
    });
    if (pausedUntil !== null && pausedUntil > attemptedAt) {
      await this.targets.recordSkip({
        workspaceId: target.workspaceId,
        connectionId: target.connectionId,
        attemptedAt,
      });
      return { status: 'skipped' };
    }

    try {
      const window = TrackedMentionSync.window({ target, now: attemptedAt });
      const read = await this.read({ target, window });
      await this.collection.collect({
        recipient: {
          userId: target.connectedBy,
          workspaceId: target.workspaceId,
          connectionId: target.connectionId,
          handle: target.handle,
        },
        mentions: read.mentions,
        now: attemptedAt,
      });
      await this.targets.recordSuccess({
        workspaceId: target.workspaceId,
        connectionId: target.connectionId,
        attemptedAt,
        syncedThrough: TrackedMentionSync.syncedThrough({
          target,
          read,
          attemptedAt,
        }),
        truncated: read.truncated,
        windowStartedAt: read.truncated ? window.since : null,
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

  private readableProviders(): MentionTarget['provider'][] {
    const providers: MentionTarget['provider'][] = [];
    if (this.githubReader !== null && this.githubVault !== null) {
      providers.push('github');
    }
    if (this.jiraReader !== null && this.jiraVault !== null) {
      providers.push('jira');
    }
    return providers;
  }

  private async read(props: {
    target: MentionTarget;
    window: ReadWindow;
  }): Promise<ReadMentions> {
    const { target } = props;
    const since = props.window.since.toISOString();
    const updatedFrom =
      props.window.updatedFrom === null
        ? {}
        : { updatedFrom: props.window.updatedFrom.toISOString() };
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
        ...updatedFrom,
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
      ...updatedFrom,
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
      workspaceId: target.workspaceId,
      connectionId: target.connectionId,
      attemptedAt: props.attemptedAt,
      error: MentionSyncFailures.describe({ error, provider: target.provider }),
    });
    return { status: 'failed', error: `${error.name}: ${error.message}` };
  }

  /** The window of this read. While a cut-short read is being continued its window start stays where it began, so comments written before the resume point on issues not yet reached are kept, and only the search for issues starts from the resume point. */
  private static window(props: {
    target: MentionTarget;
    now: Date;
  }): ReadWindow {
    const resume = TrackedMentionSync.since(props);
    const started = props.target.windowStartedAt;
    if (started === null) {
      return { since: resume, updatedFrom: null };
    }
    const floor = props.now.getTime() - maxMentionAgeMilliseconds;
    return {
      since: new Date(Math.max(floor, started.getTime())),
      updatedFrom: resume,
    };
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

  /** Where the next read starts from, plus the overlap it will step back by. A complete read ends where it began; a cut-short one ends where the reader stopped, so what it did not reach is still ahead, and never later than now. */
  private static syncedThrough(props: {
    target: MentionTarget;
    read: ReadMentions;
    attemptedAt: Date;
  }): Date | null {
    if (!props.read.truncated) {
      return props.attemptedAt;
    }
    if (props.read.resumeFrom === null) {
      return props.target.lastSyncedAt;
    }
    return new Date(
      Math.min(
        props.attemptedAt.getTime(),
        Date.parse(props.read.resumeFrom) + mentionReadOverlapMilliseconds,
      ),
    );
  }
}
