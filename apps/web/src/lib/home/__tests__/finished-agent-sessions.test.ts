import { describe, expect, it } from 'vitest';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import { Fixtures } from '#lib/home/__tests__/support/since-yesterday-fixtures.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
import { HomeFeed } from '#lib/home/home-feed.ts';
import {
  FinishedAgentSessions,
  maxFinishedSessionRows,
} from '#lib/home/finished-agent-sessions.ts';

const { session } = SampleAgentSessions;
const now = SampleAgentSessions.at(0);
const dayInMinutes = 24 * 60;

/** Sessions that completed `minutes` before noon, and the list Home would read them from. */
class Sessions {
  static finished(sessions: ReturnType<typeof session>[]) {
    return new FinishedAgentSessions({ sessions, now });
  }

  static done(sessionId: string, minutes: number, benchId?: string | null) {
    const parent = { status: 'complete' as const, minutes };
    return benchId === undefined
      ? session(sessionId, { parent })
      : session(sessionId, { benchId, parent });
  }
}

const { finished, done } = Sessions;

describe('FinishedAgentSessions 24-hour boundary', () => {
  it('counts a session that completed exactly 24 hours ago', () => {
    expect(finished([done('edge', dayInMinutes)]).count).toBe(1);
  });

  it('leaves out a session that completed a minute before the last 24 hours', () => {
    expect(finished([done('old', dayInMinutes + 1)]).count).toBe(0);
  });
});

describe('FinishedAgentSessions what counts as finished', () => {
  it('counts only sessions whose own status is complete', () => {
    const count = finished([
      done('good', 5),
      session('failed', { parent: { status: 'failed', minutes: 5 } }),
      session('errored', { parent: { status: 'error', minutes: 5 } }),
      session('lost', {
        parent: { status: 'working', liveness: 'lost', minutes: 5 },
      }),
      session('working', { parent: { status: 'working', minutes: 5 } }),
      session('subagents-only', {
        parent: null,
        subagents: [
          SampleAgentSessions.subagent('helper', { status: 'complete' }),
        ],
      }),
    ]).count;

    expect(count).toBe(1);
  });
});

describe('FinishedAgentSessions sections', () => {
  it('groups sessions per bench, the most recently active bench first and No bench last', () => {
    const sections = finished([
      done('a', 40, 'studio'),
      done('b', 10, 'lab'),
      done('c', 5, null),
      done('d', 20, 'studio'),
    ]).sections;

    expect(sections.map(({ title }) => title)).toEqual([
      'lab',
      'studio',
      'No bench',
    ]);
    expect(sections[1]?.summary).toBe('2 finished');
    expect(
      sections[1]?.sessions?.map(({ session: each }) => each.sessionId),
    ).toEqual(['d', 'a']);
  });

  it('gives each row its duration and a link to its row on the Agents page', () => {
    const row = finished([done('one', 5)]).sections[0]?.sessions?.[0];

    expect(row?.duration).toBe('30 min');
    expect(row?.href).toBe(
      `/agents?reportedBy=${SampleAgentSessions.REPORTED_BY}&session=one`,
    );
  });

  it('shows at most the row cap while counting every finished session', () => {
    const many = Array.from({ length: 8 }, (_, index) =>
      done(`s${String(index)}`, index + 1, index < 4 ? 'studio' : 'lab'),
    );
    const result = finished(many);

    const shown = result.sections.flatMap(({ sessions }) => sessions ?? []);
    expect(result.count).toBe(8);
    expect(shown).toHaveLength(maxFinishedSessionRows);
  });

  it('has no sections when nothing finished', () => {
    expect(finished([]).sections).toEqual([]);
  });
});

const sevenEpics = SampleObjectives.initiative({
  epics: Array.from({ length: 7 }, (_, index) =>
    Fixtures.epic({
      id: `E_${String(index)}`,
      own: 10 + index,
      first: 100 * (index + 1),
    }),
  ),
});

describe('SinceYesterdayGroups finished agent sessions', () => {
  it('adds one group counting the sessions that completed in the last day, after Releases', () => {
    const groups = Fixtures.groups({
      merges: [Fixtures.merge({ id: 'm1' })],
      releases: [
        SampleFeed.release({ id: 'r1', publishedAt: Fixtures.hoursAgo(1) }),
      ],
      objectives: null,
      agentSessions: [
        done('a', 10, 'studio'),
        done('b', 20, 'lab'),
        done('stale', 25 * 60, 'lab'),
        SampleAgentSessions.session('failed', {
          parent: { status: 'failed', minutes: 5 },
        }),
      ],
    });

    expect(groups.map(({ kind }) => kind)).toEqual([
      'releases',
      'agent-sessions',
      'other-merges',
    ]);
    expect(groups[1]).toMatchObject({
      id: 'agent-sessions',
      title: 'Finished agent sessions',
      summary: '2 finished',
      href: '/agents',
    });
    expect(groups[1]?.sections.map(({ title }) => title)).toEqual([
      'studio',
      'lab',
    ]);
  });

  it('is absent when no session finished in the last day', () => {
    const groups = Fixtures.groups({
      merges: [Fixtures.merge({ id: 'm1' })],
      objectives: null,
      agentSessions: [done('stale', 25 * 60, 'lab')],
    });

    expect(groups.map(({ kind }) => kind)).toEqual(['other-merges']);
  });
});

describe('SinceYesterdayGroups finished agent sessions under the cap', () => {
  it('keeps its place among the six items by folding epics first', () => {
    const groups = Fixtures.groups({
      merges: [
        ...Fixtures.mergesFor([7, 6, 5, 4, 3, 2, 1]),
        Fixtures.merge({ id: 'o1' }),
      ],
      objectives: Fixtures.state([sevenEpics]),
      agentSessions: [done('a', 10, 'studio')],
    });

    expect(groups).toHaveLength(6);
    expect(groups.map(({ kind }) => kind).slice(-3)).toEqual([
      'more-epics',
      'agent-sessions',
      'other-merges',
    ]);
  });
});

/** Home's Since yesterday for a GitHub state, with or without a session that finished ten minutes ago. */
class Home {
  static kinds(state: GithubFeedState, finishedOne: boolean): string[] {
    const agentSessions = finishedOne ? [done('one', 10, 'studio')] : [];
    return new HomeFeed({ state, now, agentSessions }).sinceYesterday.map(
      ({ kind }) => kind,
    );
  }
}

const failed: GithubFeedState = { status: 'failed' };
const notConnected: GithubFeedState = {
  status: 'loaded',
  feed: SampleFeed.feed({ connections: [] }),
};
const firstSync: GithubFeedState = {
  status: 'loaded',
  feed: SampleFeed.feed({
    connections: [SampleFeed.connection({ lastSyncedAt: null })],
    recentMerges: [SampleFeed.pull({ id: 'merged', mergedAt: now })],
  }),
};

describe('HomeFeed sinceYesterday finished agent sessions without GitHub', () => {
  it('returns just the sessions group when the feed failed', () => {
    expect(Home.kinds(failed, true)).toEqual(['agent-sessions']);
  });

  it('returns no group when the feed failed and nothing finished', () => {
    expect(Home.kinds(failed, false)).toEqual([]);
  });

  it('returns just the sessions group when GitHub is not connected', () => {
    expect(Home.kinds(notConnected, true)).toEqual(['agent-sessions']);
    expect(Home.kinds(notConnected, false)).toEqual([]);
  });

  it('returns just the sessions group during the first sync, whatever merges the feed holds', () => {
    expect(Home.kinds(firstSync, true)).toEqual(['agent-sessions']);
    expect(Home.kinds(firstSync, false)).toEqual([]);
  });
});
