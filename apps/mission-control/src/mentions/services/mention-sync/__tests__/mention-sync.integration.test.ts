import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MentionSyncRig,
  sevenDaysAgo,
} from '#src/mentions/__tests__/support/mention-sync-rig.ts';
import {
  githubId,
  jiraId,
} from '#src/mentions/__tests__/support/synthetic-mention-targets.ts';
import {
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

describe('TrackedMentionSync over a burst of Jira updates', () => {
  it('starts each continued read strictly later than the last', async () => {
    rig.jira.answer = (query) => {
      const from = Date.parse(query.updatedFrom ?? query.since);
      return {
        mentions: [],
        truncated: true,
        resumeFrom: new Date(from + 60_000).toISOString(),
      };
    };
    const sync = rig.build();

    await sync.syncConnection({ connectionId: jiraId });
    await sync.syncConnection({ connectionId: jiraId });
    await sync.syncConnection({ connectionId: jiraId });

    const starts = rig.jira.reads.map(({ updatedFrom }) =>
      updatedFrom === undefined ? null : Date.parse(updatedFrom),
    );
    expect(starts[0]).toBeNull();
    expect(starts[2]).toBeGreaterThan(starts[1] ?? Infinity);
  });
});
