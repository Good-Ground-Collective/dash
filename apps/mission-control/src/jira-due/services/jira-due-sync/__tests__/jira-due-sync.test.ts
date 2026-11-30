import { TrackerRateLimitedError } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryJiraDueTargets } from '#src/jira-due/__tests__/support/in-memory-jira-due-targets.ts';
import { RecordingJiraDueAttention } from '#src/jira-due/__tests__/support/recording-jira-due-attention.ts';
import {
  ScriptedDueWorkReader,
  syntheticIssue,
} from '#src/jira-due/__tests__/support/scripted-due-work-reader.ts';
import { TrackedJiraDueSync } from '#src/jira-due/services/jira-due-sync/jira-due-sync.ts';

const now = new Date('2026-11-30T12:00:00.000Z');
const adaId = '00000000-0000-4000-8000-0000000000a1';
const siteId = '00000000-0000-4000-8000-0000000000c1';
const credentials = {
  site: 'example.atlassian.net',
  email: 'ada@example.com',
  token: 'synthetic-token',
};

let reader: ScriptedDueWorkReader;
let attention: RecordingJiraDueAttention;
let targets: InMemoryJiraDueTargets;
let opened: string[];

class SyncOf {
  static build(props: { vaultOpens?: boolean } = {}) {
    return new TrackedJiraDueSync({
      reader,
      vault: {
        open: async ({ connectionId }) => {
          opened.push(connectionId);
          return props.vaultOpens === false ? null : credentials;
        },
      },
      targets,
      attention,
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
  reader = new ScriptedDueWorkReader();
  attention = new RecordingJiraDueAttention();
  opened = [];
  targets = new InMemoryJiraDueTargets({
    connections: [
      {
        connectionId: siteId,
        connectedBy: adaId,
        lastAttemptedAt: null,
        rateLimitedUntil: null,
      },
    ],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TrackedJiraDueSync reads', () => {
  it('raises what Jira says is due for the person who connected the site', async () => {
    reader.work = {
      items: [syntheticIssue.overdue, syntheticIssue.thisWeek],
      truncated: false,
    };

    const outcome = await SyncOf.build().syncConnection({
      connectionId: siteId,
    });

    expect(outcome).toEqual({ status: 'synced' });
    expect(reader.reads).toEqual([credentials]);
    expect(attention.replacements).toEqual([
      {
        userId: adaId,
        connectionId: siteId,
        issues: [syntheticIssue.overdue, syntheticIssue.thisWeek],
        resolveDueBefore: null,
      },
    ]);
    expect(targets.attempts).toMatchObject([
      { outcome: 'success', attemptedAt: now, truncated: false },
    ]);
  });

  it('hands an empty read over too, so every raised issue clears', async () => {
    await SyncOf.build().syncConnection({ connectionId: siteId });

    expect(attention.replacements).toMatchObject([
      { issues: [], resolveDueBefore: null },
    ]);
  });

  it('limits what a capped read clears to issues due before the last one it kept', async () => {
    reader.work = {
      items: [syntheticIssue.overdue, syntheticIssue.thisWeek],
      truncated: true,
    };

    await SyncOf.build().syncConnection({ connectionId: siteId });

    expect(attention.replacements).toMatchObject([
      { resolveDueBefore: syntheticIssue.thisWeek.dueDate },
    ]);
    expect(targets.attempts).toMatchObject([{ truncated: true }]);
  });

  it('lists the connections to read this run', async () => {
    expect(await SyncOf.build().dueConnectionIds()).toEqual([siteId]);
  });
});

describe('TrackedJiraDueSync pauses', () => {
  it('skips a connection paused by a rate limit without opening its token or reading', async () => {
    targets = new InMemoryJiraDueTargets({
      connections: [
        {
          connectionId: siteId,
          connectedBy: adaId,
          lastAttemptedAt: new Date('2026-11-30T11:55:00.000Z'),
          rateLimitedUntil: new Date('2026-11-30T12:05:00.000Z'),
        },
      ],
    });

    const outcome = await SyncOf.build().syncConnection({
      connectionId: siteId,
    });

    expect(outcome).toEqual({ status: 'skipped' });
    expect(opened).toEqual([]);
    expect(reader.reads).toEqual([]);
    expect(attention.replacements).toEqual([]);
  });

  it('reads again once the pause has passed', async () => {
    targets = new InMemoryJiraDueTargets({
      connections: [
        {
          connectionId: siteId,
          connectedBy: adaId,
          lastAttemptedAt: new Date('2026-11-30T11:40:00.000Z'),
          rateLimitedUntil: new Date('2026-11-30T11:50:00.000Z'),
        },
      ],
    });

    const outcome = await SyncOf.build().syncConnection({
      connectionId: siteId,
    });

    expect(outcome).toEqual({ status: 'synced' });
  });

  it('pauses the connection when Jira rate limits it, and changes nothing raised', async () => {
    const resetAt = new Date('2026-11-30T12:10:00.000Z');
    reader.failure = new TrackerRateLimitedError({
      provider: 'jira',
      resetAt,
    });

    const outcome = await SyncOf.build().syncConnection({
      connectionId: siteId,
    });
    const again = await SyncOf.build().syncConnection({ connectionId: siteId });

    expect(outcome.status).toBe('failed');
    expect(again).toEqual({ status: 'skipped' });
    expect(attention.replacements).toEqual([]);
    expect(targets.attempts).toMatchObject([
      {
        outcome: 'failure',
        rateLimitedUntil: resetAt,
        error: expect.stringContaining('rate limit'),
      },
    ]);
    expect(reader.reads).toHaveLength(1);
  });
});

describe('TrackedJiraDueSync failures', () => {
  it('records a failed read without clearing anything and without leaking Jira’s words', async () => {
    reader.failure = Object.assign(new Error('secret request detail'), {
      status: 503,
    });

    const outcome = await SyncOf.build().syncConnection({
      connectionId: siteId,
    });

    expect(outcome.status).toBe('failed');
    expect(attention.replacements).toEqual([]);
    expect(targets.attempts).toMatchObject([
      { outcome: 'failure', error: expect.not.stringContaining('secret') },
    ]);
  });
});

describe('TrackedJiraDueSync unreadable connections', () => {
  it('records a stored token that no longer opens, and reads nothing', async () => {
    const outcome = await SyncOf.build({ vaultOpens: false }).syncConnection({
      connectionId: siteId,
    });

    expect(outcome.status).toBe('failed');
    expect(reader.reads).toEqual([]);
    expect(targets.attempts).toMatchObject([
      { outcome: 'failure', error: expect.stringContaining('add the site') },
    ]);
  });

  it('records a failure to raise as a failed read, and does not note a good one', async () => {
    attention.failure = new Error('database down');

    const outcome = await SyncOf.build().syncConnection({
      connectionId: siteId,
    });

    expect(outcome.status).toBe('failed');
    expect(targets.attempts).toMatchObject([{ outcome: 'failure' }]);
  });

  it('skips a connection it does not know', async () => {
    const outcome = await SyncOf.build().syncConnection({
      connectionId: '00000000-0000-4000-8000-0000000000ff',
    });

    expect(outcome).toEqual({ status: 'skipped' });
  });

  it('reads nothing when Jira tokens are off', async () => {
    const off = new TrackedJiraDueSync({
      reader,
      vault: null,
      targets,
      attention,
    });

    expect(await off.dueConnectionIds()).toEqual([]);
    expect(await off.syncConnection({ connectionId: siteId })).toEqual({
      status: 'skipped',
    });
  });
});
