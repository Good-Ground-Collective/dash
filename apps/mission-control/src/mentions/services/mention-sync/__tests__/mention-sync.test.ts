import {
  GuestTokenRejectedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MentionSyncRig,
  sevenDaysAgo,
} from '#src/mentions/__tests__/support/mention-sync-rig.ts';
import {
  githubId,
  jiraId,
  SyntheticMentionTargets,
} from '#src/mentions/__tests__/support/synthetic-mention-targets.ts';
import {
  ada,
  now,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';

let rig: MentionSyncRig;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  rig = new MentionSyncRig();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TrackedMentionSync reads', () => {
  it('collects a GitHub organization’s mentions for the person who connected it', async () => {
    rig.github.mentions = [SyntheticMentions.github()];

    const outcome = await rig.build().syncConnection({
      connectionId: githubId,
    });

    expect(outcome).toEqual({ status: 'synced' });
    expect(rig.github.reads).toEqual([
      {
        connectionId: githubId,
        organization: 'acme-widgets',
        token: 'synthetic-pat',
        since: sevenDaysAgo,
      },
    ]);
    expect(rig.mentions.kept).toMatchObject([
      { userId: ada.userId, connectionId: githubId, provider: 'github' },
    ]);
    expect(rig.targets.attempts).toMatchObject([
      { outcome: 'success', attemptedAt: now, truncated: false },
    ]);
  });

  it('collects a Jira site’s mentions of the account it acts as, and records that the read was cut short', async () => {
    rig.jira.mentions = [SyntheticMentions.jira()];

    await rig.build().syncConnection({ connectionId: jiraId });

    expect(rig.jira.reads).toEqual([
      {
        site: 'example.atlassian.net',
        email: 'ada@example.com',
        token: 'synthetic-token',
        accountId: ada.accountId,
        since: sevenDaysAgo,
      },
    ]);
    expect(rig.mentions.kept).toMatchObject([{ provider: 'jira' }]);
    expect(rig.targets.attempts).toMatchObject([
      { outcome: 'success', truncated: true },
    ]);
  });

  it('drops the noise before anything is kept', async () => {
    rig.github.mentions = [
      SyntheticMentions.github({
        author: {
          handle: 'github-actions[bot]',
          name: 'github-actions[bot]',
          accountType: 'Bot',
        },
      }),
    ];

    await rig.build().syncConnection({ connectionId: githubId });

    expect(rig.mentions.kept).toEqual([]);
  });
});

describe('TrackedMentionSync skipping', () => {
  it('skips a connection the provider’s rate limit has paused', async () => {
    await rig.pauses.pause({
      connectionId: githubId,
      until: new Date('2026-12-01T12:05:00.000Z'),
    });

    const outcome = await rig.build().syncConnection({
      connectionId: githubId,
    });

    expect(outcome).toEqual({ status: 'skipped' });
    expect(rig.github.reads).toEqual([]);
  });

  it('notes a paused connection as tried, so it gives way to the others', async () => {
    await rig.pauses.pause({
      connectionId: githubId,
      until: new Date('2026-12-01T12:05:00.000Z'),
    });

    await rig.build().syncConnection({ connectionId: githubId });

    expect(rig.targets.attempts).toMatchObject([
      { connectionId: githubId, outcome: 'skip', attemptedAt: now },
    ]);
  });

  it('skips a connection whose provider no integration reads', async () => {
    const sync = rig.build({ readable: [] });

    expect(await sync.dueConnectionIds()).toEqual([]);
    expect(await sync.syncConnection({ connectionId: githubId })).toEqual({
      status: 'skipped',
    });
  });
});

describe('TrackedMentionSync failures', () => {
  it('pauses the connection until a rate limit ends and records when Dash reads again', async () => {
    const resetAt = new Date('2026-12-01T12:30:00.000Z');
    rig.github.failure = new TrackerRateLimitedError({
      provider: 'github',
      resetAt,
    });

    const outcome = await rig.build().syncConnection({
      connectionId: githubId,
    });

    expect(outcome.status).toBe('failed');
    expect(await rig.pauses.pausedUntil({ connectionId: githubId })).toEqual(
      resetAt,
    );
    expect(rig.targets.attempts[0]?.error).toContain('12:30 UTC');
  });

  it('tells the person to add the organization again when its token is refused', async () => {
    rig.github.failure = new GuestTokenRejectedError({ provider: 'github' });

    await rig.build().syncConnection({ connectionId: githubId });

    expect(rig.targets.attempts[0]?.error).toContain(
      'add the organization again',
    );
  });

  it('tells the person to add the connection again when its stored token no longer opens', async () => {
    const outcome = await rig.build({ vaultsOpen: false }).syncConnection({
      connectionId: jiraId,
    });

    expect(outcome.status).toBe('failed');
    expect(rig.targets.attempts[0]?.error).toContain(
      'Jira connection’s stored token',
    );
  });
});

describe('TrackedMentionSync where a read starts', () => {
  it('reads on from just before the last read finished', async () => {
    rig.withTargets(
      SyntheticMentionTargets.github({
        lastSyncedAt: new Date('2026-12-01T11:30:00.000Z'),
      }),
    );

    await rig.build().syncConnection({ connectionId: githubId });

    expect(rig.github.reads[0]?.since).toBe('2026-12-01T11:20:00.000Z');
  });

  it('never reads back past seven days, however long ago the last read was', async () => {
    rig.withTargets(
      SyntheticMentionTargets.github({
        lastSyncedAt: new Date('2026-10-01T00:00:00.000Z'),
      }),
    );

    await rig.build().syncConnection({ connectionId: githubId });

    expect(rig.github.reads[0]?.since).toBe(sevenDaysAgo);
  });
});

describe('TrackedMentionSync reads cut short', () => {
  it('leaves a cut-short read’s remainder to the next, which reaches a mention past the first page', async () => {
    const firstPage = SyntheticMentions.github({ externalId: 'IC_first' });
    const beyond = SyntheticMentions.github({ externalId: 'IC_beyond' });
    rig.github.answer = (query) =>
      query.updatedFrom === undefined
        ? {
            mentions: [firstPage],
            truncated: true,
            resumeFrom: '2026-12-01T10:00:00.000Z',
          }
        : { mentions: [beyond], truncated: false, resumeFrom: null };
    const sync = rig.build();

    await sync.syncConnection({ connectionId: githubId });
    await sync.syncConnection({ connectionId: githubId });

    expect(rig.github.reads.map(({ updatedFrom }) => updatedFrom)).toEqual([
      undefined,
      '2026-12-01T10:00:00.000Z',
    ]);
    expect(rig.mentions.kept.map(({ externalId }) => externalId)).toEqual([
      'IC_first',
      'IC_beyond',
    ]);
    expect(rig.targets.attempts).toMatchObject([
      {
        truncated: true,
        syncedThrough: new Date('2026-12-01T10:10:00.000Z'),
        windowStartedAt: new Date(sevenDaysAgo),
      },
      { truncated: false, syncedThrough: now, windowStartedAt: null },
    ]);
  });
});

describe('TrackedMentionSync resuming without a resume point', () => {
  it('keeps where it was when a cut-short read does not say where it stopped', async () => {
    rig.withTargets(
      SyntheticMentionTargets.github({
        lastSyncedAt: new Date('2026-12-01T11:30:00.000Z'),
      }),
    );
    rig.github.answer = () => ({
      mentions: [],
      truncated: true,
      resumeFrom: null,
    });
    const sync = rig.build();

    await sync.syncConnection({ connectionId: githubId });
    await sync.syncConnection({ connectionId: githubId });

    expect(rig.github.reads.map(({ since }) => since)).toEqual([
      '2026-12-01T11:20:00.000Z',
      '2026-12-01T11:20:00.000Z',
    ]);
  });

  it('reads again from the same moment after a failure', async () => {
    rig.github.failure = new Error('network down');
    const sync = rig.build();
    await sync.syncConnection({ connectionId: githubId });

    rig.github.failure = undefined;
    await sync.syncConnection({ connectionId: githubId });

    expect(rig.github.reads.map(({ since }) => since)).toEqual([
      sevenDaysAgo,
      sevenDaysAgo,
    ]);
  });
});

describe('TrackedMentionSync which connections it reads', () => {
  it('still schedules a connection it can read behind more it cannot than a run takes', async () => {
    rig.withTargets(
      ...Array.from({ length: 60 }, (_, index) =>
        SyntheticMentionTargets.jira({
          connectionId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        }),
      ),
      SyntheticMentionTargets.github(),
    );

    const due = await rig.build({ readable: ['github'] }).dueConnectionIds();

    expect(due).toEqual([githubId]);
  });
});

describe('TrackedMentionSync continuing a cut-short read', () => {
  it('keeps a mention on an issue first reached after a cut-short read, written before the resume point', async () => {
    const reachedLater = SyntheticMentions.github({
      externalId: 'IC_reached_later',
      createdAt: '2026-12-01T09:00:00.000Z',
    });
    rig.github.answer = (query) =>
      query.updatedFrom === undefined
        ? {
            mentions: [],
            truncated: true,
            resumeFrom: '2026-12-01T10:00:00.000Z',
          }
        : {
            mentions: [reachedLater].filter(
              ({ createdAt }) => createdAt >= query.since,
            ),
            truncated: false,
            resumeFrom: null,
          };
    const sync = rig.build();

    await sync.syncConnection({ connectionId: githubId });
    await sync.syncConnection({ connectionId: githubId });

    expect(rig.github.reads[1]).toMatchObject({
      since: sevenDaysAgo,
      updatedFrom: '2026-12-01T10:00:00.000Z',
    });
    expect(rig.mentions.kept.map(({ externalId }) => externalId)).toEqual([
      'IC_reached_later',
    ]);
  });

  it('keeps the window start through every cut-short read and reads from the resume point alone once a read completes', async () => {
    const resumes = [
      '2026-12-01T08:00:00.000Z',
      '2026-12-01T10:00:00.000Z',
      null,
    ];
    rig.github.answer = () => {
      const resumeFrom = resumes.shift() ?? null;
      return { mentions: [], truncated: resumeFrom !== null, resumeFrom };
    };
    const sync = rig.build();

    await sync.syncConnection({ connectionId: githubId });
    await sync.syncConnection({ connectionId: githubId });
    await sync.syncConnection({ connectionId: githubId });
    await sync.syncConnection({ connectionId: githubId });

    expect(
      rig.github.reads.map(({ since, updatedFrom }) => [since, updatedFrom]),
    ).toEqual([
      [sevenDaysAgo, undefined],
      [sevenDaysAgo, '2026-12-01T08:00:00.000Z'],
      [sevenDaysAgo, '2026-12-01T10:00:00.000Z'],
      [now.toISOString().replace('12:00:00.000', '11:50:00.000'), undefined],
    ]);
  });
});
