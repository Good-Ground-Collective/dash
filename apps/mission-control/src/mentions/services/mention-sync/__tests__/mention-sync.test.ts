import {
  GuestTokenRejectedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryRateLimitPauses } from '#src/connections/__tests__/support/in-memory-rate-limit-pauses.ts';
import { InMemoryMentionTargets } from '#src/mentions/__tests__/support/in-memory-mention-targets.ts';
import { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import {
  ScriptedGithubReader,
  ScriptedJiraReader,
} from '#src/mentions/__tests__/support/scripted-mention-readers.ts';
import {
  ada,
  now,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import type { MentionTarget } from '#src/mentions/contracts/mention-target.ts';
import { StoringMentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';
import { TrackedMentionSync } from '#src/mentions/services/mention-sync/mention-sync.ts';

const githubId = '00000000-0000-4000-8000-0000000000c1';
const jiraId = '00000000-0000-4000-8000-0000000000c2';
const sevenDaysAgo = '2026-11-24T12:00:00.000Z';

class Targets {
  static github(overrides: Partial<MentionTarget> = {}): MentionTarget {
    return {
      connectionId: githubId,
      provider: 'github',
      connectedBy: ada.userId,
      handle: ada.login,
      lastAttemptedAt: null,
      lastSyncedAt: null,
      ...overrides,
    };
  }

  static jira(): MentionTarget {
    return Targets.github({
      connectionId: jiraId,
      provider: 'jira',
      handle: ada.accountId,
    });
  }
}

let github: ScriptedGithubReader;
let jira: ScriptedJiraReader;
let mentions: InMemoryMentions;
let targets: InMemoryMentionTargets;
let pauses: InMemoryRateLimitPauses;

class SyncOf {
  static build(props: { vaultsOpen?: boolean } = {}) {
    const opens = props.vaultsOpen !== false;
    return new TrackedMentionSync({
      githubReader: github,
      githubVault: {
        open: async () =>
          opens
            ? { organization: 'acme-widgets', token: 'synthetic-pat' }
            : null,
      },
      jiraReader: jira,
      jiraVault: {
        open: async () =>
          opens
            ? {
                site: 'example.atlassian.net',
                email: 'ada@example.com',
                token: 'synthetic-token',
              }
            : null,
      },
      targets,
      pauses,
      collection: new StoringMentionCollection({
        filter: new RuledMentionNoiseFilter(),
        mentions,
      }),
    });
  }

  static withTargets(...connections: MentionTarget[]): void {
    targets = new InMemoryMentionTargets({ connections });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  github = new ScriptedGithubReader();
  jira = new ScriptedJiraReader();
  mentions = new InMemoryMentions();
  pauses = new InMemoryRateLimitPauses();
  SyncOf.withTargets(Targets.github(), Targets.jira());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TrackedMentionSync reads', () => {
  it('collects a GitHub organization’s mentions for the person who connected it', async () => {
    github.mentions = [SyntheticMentions.github()];

    const outcome = await SyncOf.build().syncConnection({
      connectionId: githubId,
    });

    expect(outcome).toEqual({ status: 'synced' });
    expect(github.reads).toEqual([
      {
        connectionId: githubId,
        organization: 'acme-widgets',
        token: 'synthetic-pat',
        since: sevenDaysAgo,
      },
    ]);
    expect(mentions.kept).toMatchObject([
      { userId: ada.userId, connectionId: githubId, provider: 'github' },
    ]);
    expect(targets.attempts).toMatchObject([
      { outcome: 'success', attemptedAt: now, truncated: false },
    ]);
  });

  it('collects a Jira site’s mentions of the account it acts as, and records that the read was cut short', async () => {
    jira.mentions = [SyntheticMentions.jira()];

    await SyncOf.build().syncConnection({ connectionId: jiraId });

    expect(jira.reads).toEqual([
      {
        site: 'example.atlassian.net',
        email: 'ada@example.com',
        token: 'synthetic-token',
        accountId: ada.accountId,
        since: sevenDaysAgo,
      },
    ]);
    expect(mentions.kept).toMatchObject([{ provider: 'jira' }]);
    expect(targets.attempts).toMatchObject([
      { outcome: 'success', truncated: true },
    ]);
  });

  it('drops the noise before anything is kept', async () => {
    github.mentions = [
      SyntheticMentions.github({
        author: {
          handle: 'github-actions[bot]',
          name: 'github-actions[bot]',
          accountType: 'Bot',
        },
      }),
    ];

    await SyncOf.build().syncConnection({ connectionId: githubId });

    expect(mentions.kept).toEqual([]);
  });
});

describe('TrackedMentionSync where a read starts', () => {
  it('reads on from just before the last read finished', async () => {
    SyncOf.withTargets(
      Targets.github({ lastSyncedAt: new Date('2026-12-01T11:30:00.000Z') }),
    );

    await SyncOf.build().syncConnection({ connectionId: githubId });

    expect(github.reads[0]?.since).toBe('2026-12-01T11:20:00.000Z');
  });

  it('never reads back past seven days, however long ago the last read was', async () => {
    SyncOf.withTargets(
      Targets.github({ lastSyncedAt: new Date('2026-10-01T00:00:00.000Z') }),
    );

    await SyncOf.build().syncConnection({ connectionId: githubId });

    expect(github.reads[0]?.since).toBe(sevenDaysAgo);
  });

  it('reads again from the same moment after a failure', async () => {
    github.failure = new Error('network down');
    const sync = SyncOf.build();
    await sync.syncConnection({ connectionId: githubId });

    github.failure = undefined;
    await sync.syncConnection({ connectionId: githubId });

    expect(github.reads.map(({ since }) => since)).toEqual([
      sevenDaysAgo,
      sevenDaysAgo,
    ]);
  });
});

describe('TrackedMentionSync skipping', () => {
  it('skips a connection the provider’s rate limit has paused', async () => {
    await pauses.pause({
      connectionId: githubId,
      until: new Date('2026-12-01T12:05:00.000Z'),
    });

    const outcome = await SyncOf.build().syncConnection({
      connectionId: githubId,
    });

    expect(outcome).toEqual({ status: 'skipped' });
    expect(github.reads).toEqual([]);
  });

  it('skips a connection whose provider no integration reads', async () => {
    const sync = new TrackedMentionSync({
      githubReader: null,
      githubVault: null,
      jiraReader: null,
      jiraVault: null,
      targets,
      pauses,
      collection: new StoringMentionCollection({
        filter: new RuledMentionNoiseFilter(),
        mentions,
      }),
    });

    expect(await sync.dueConnectionIds()).toEqual([]);
    expect(await sync.syncConnection({ connectionId: githubId })).toEqual({
      status: 'skipped',
    });
  });
});

describe('TrackedMentionSync failures', () => {
  it('pauses the connection until a rate limit ends and records when Dash reads again', async () => {
    const resetAt = new Date('2026-12-01T12:30:00.000Z');
    github.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt,
    });

    const outcome = await SyncOf.build().syncConnection({
      connectionId: githubId,
    });

    expect(outcome.status).toBe('failed');
    expect(await pauses.pausedUntil({ connectionId: githubId })).toEqual(
      resetAt,
    );
    expect(targets.attempts[0]?.error).toContain('12:30 UTC');
  });

  it('tells the person to add the organization again when its token is refused', async () => {
    github.failure = new GuestTokenRejectedError({ provider: 'github' });

    await SyncOf.build().syncConnection({ connectionId: githubId });

    expect(targets.attempts[0]?.error).toContain('add the organization again');
  });

  it('tells the person to add the connection again when its stored token no longer opens', async () => {
    const outcome = await SyncOf.build({ vaultsOpen: false }).syncConnection({
      connectionId: jiraId,
    });

    expect(outcome.status).toBe('failed');
    expect(targets.attempts[0]?.error).toContain(
      'Jira connection’s stored token',
    );
  });
});
