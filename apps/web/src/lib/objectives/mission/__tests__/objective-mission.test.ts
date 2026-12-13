import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

class Missions {
  static running(): ObjectiveMission {
    return new ObjectiveMission({ report: SampleMissions.running() });
  }
}

describe('ObjectiveMission state', () => {
  it('is running while the orchestrator has work of its own, even with a ticket waiting on you', () => {
    const mission = Missions.running();

    expect(mission.state).toBe('running');
    expect(mission.health.stateAt(mission.receivedAt).label).toBe('Running');
  });

  it('is waiting on you when only you can move it on', () => {
    const report = SampleMissions.running({ next: [] });

    const mission = new ObjectiveMission({ report });

    expect(mission.health.stateAt(mission.receivedAt).label).toBe(
      'Waiting on you',
    );
  });

  it('is complete once every ticket is done, whatever else is reported', () => {
    const report = SampleMissions.running({ complete: true, next: [] });

    const mission = new ObjectiveMission({ report });

    expect(mission.health.stateAt(mission.receivedAt).label).toBe('Complete');
  });

  it('is running when nothing waits on you and nothing is left to do yet', () => {
    const base = SampleMissions.running();
    const report = SampleMissions.running({
      next: [],
      awaitingHuman: [],
      counts: { ...base.status.counts, awaitingHuman: 0 },
    });

    expect(new ObjectiveMission({ report }).state).toBe('running');
  });
});

describe('ObjectiveMission header', () => {
  it('names the epic, the harness and a short session id', () => {
    const mission = Missions.running();

    expect(mission.epic).toBe('Epic #41 Sync queue');
    expect(mission.harness).toBe('Claude Code');
    expect(mission.session).toBe('3b7e9f20');
  });
});

describe('ObjectiveMission waves', () => {
  it('marks a wave Done when every ticket is done, the lowest open wave Now, and later ones Blocked', () => {
    const waves = Missions.running().waves;

    expect(waves.map(({ number, label }) => [number, label])).toEqual([
      [0, 'Done'],
      [1, 'Now'],
      [2, 'Blocked'],
      [3, 'Blocked'],
    ]);
  });

  it('counts done, merged and in-review tickets per wave', () => {
    const [done, now] = Missions.running().waves;

    expect(done).toMatchObject({ total: 2, done: 2, merged: 2, inReview: 0 });
    expect(now).toMatchObject({ total: 3, done: 0, merged: 0, inReview: 2 });
  });

  it('does not count a done ticket without a merged pull request as merged', () => {
    const report = SampleMissions.running({
      done: [
        SampleMissions.item({ id: '40', wave: 0, status: 'done' }),
        SampleMissions.item({
          id: '42',
          wave: 0,
          status: 'done',
          pr: { number: 59, state: 'closed' },
        }),
      ],
    });
    const [wave] = new ObjectiveMission({ report }).waves;

    expect(wave).toMatchObject({ total: 2, done: 2, merged: 0 });
  });

  it('counts a merged pull request whose ticket is not yet done as merged', () => {
    const report = SampleMissions.running({
      mergeable: [
        SampleMissions.item({
          id: '44',
          wave: 1,
          status: 'in-review',
          action: 'close',
          pr: { number: 63, state: 'MERGED' },
        }),
      ],
    });
    const now = new ObjectiveMission({ report }).waves.find(
      ({ number }) => number === 1,
    );

    expect(now).toMatchObject({ done: 0, merged: 1 });
  });
});

describe('ObjectiveMission buckets', () => {
  it('lists the six buckets in order with the counts the status reports', () => {
    expect(
      Missions.running().buckets.map(({ label, count }) => [label, count]),
    ).toEqual([
      ['Startable', 1],
      ['In flight', 1],
      ['Mergeable', 1],
      ['Waiting on you', 1],
      ['Blocked', 1],
      ['Done', 2],
    ]);
  });
});

describe('ObjectiveMission waiting and next', () => {
  it('lists the tickets waiting on you', () => {
    expect(Missions.running().waiting).toEqual([
      {
        id: '45',
        reference: '#45',
        title: 'Conflict rules for offline edits',
        reasons: ['Approve the merge'],
      },
    ]);
  });

  it('lists each next action with the tickets behind it, naming the pull request to merge', () => {
    const next = Missions.running().next;

    expect(next.map(({ items }) => items.map(({ text }) => text))).toEqual([
      ['Start #47'],
      ['Merge #63'],
      ['Fix #46'],
    ]);
  });
});

describe('ObjectiveMission pull requests', () => {
  it('lists every ticket with a pull request, by number, with its verdict and reasons in words', () => {
    const pulls = Missions.running().pulls;

    expect(pulls.map(({ number }) => number)).toEqual([58, 59, 63, 64, 65]);
    expect(pulls.find(({ number }) => number === 63)).toMatchObject({
      verdict: 'Mergeable',
      ticketReference: '#44',
      href: 'https://github.com/orchard/sync/pull/63',
      reasons: [{ word: 'Approved and green' }],
    });
    expect(pulls.find(({ number }) => number === 64)).toMatchObject({
      verdict: 'Waiting on you',
      reasons: [{ word: 'Review not approved' }],
    });
  });

  it('shows draft and merged pull requests and an undocumented reason as its own code', () => {
    const report = SampleMissions.running();
    report.status.inFlight[0]?.reasons.push({
      code: 'stale-branch',
      detail: '',
    });
    const pulls = new ObjectiveMission({ report }).pulls;

    expect(pulls.find(({ number }) => number === 65)).toMatchObject({
      pullState: 'Draft',
      reasons: [{ word: 'Checks failing' }, { word: 'stale-branch' }],
    });
    expect(pulls.find(({ number }) => number === 58)?.pullState).toBe('Merged');
    expect(pulls.find(({ number }) => number === 63)?.pullState).toBeNull();
  });
});

describe('ObjectiveMission shared pull request', () => {
  it('keys a pull request on two tickets once per ticket, and keys their merge items apart', () => {
    const report = SampleMissions.running({
      mergeable: [
        SampleMissions.item({
          id: '44',
          wave: 1,
          status: 'in-review',
          action: 'merge',
          pr: { number: 63 },
        }),
        SampleMissions.item({
          id: '49',
          wave: 1,
          status: 'in-review',
          action: 'merge',
          pr: { number: 63 },
        }),
      ],
    });
    const mission = new ObjectiveMission({ report });
    const keys = mission.pulls.filter(({ number }) => number === 63);
    const merges = mission.next.find(({ action }) => action === 'merge');

    expect(keys.map(({ key }) => key)).toEqual(['44:63', '49:63']);
    expect(merges?.items.map(({ text }) => text)).toEqual([
      'Merge #63',
      'Merge #63',
    ]);
    expect(merges?.items.map(({ key }) => key)).toEqual(['44', '49']);
  });

  it('does not link a pull request whose address is not https', () => {
    const report = SampleMissions.running();
    const pull = report.status.mergeable[0]?.pr;
    if (pull) pull.url = 'javascript:alert(1)';

    expect(
      new ObjectiveMission({ report }).pulls.find(({ number }) => number === 63)
        ?.href,
    ).toBeNull();
  });
});

describe('ObjectiveMission open question', () => {
  const question = (sessionId: string) => {
    const item = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-05T10:01:00.000Z',
      sessionId,
    });
    const [ask] = item.asks;
    if (ask === undefined) throw new Error('The sample item asks a question');
    return { item, ask };
  };

  it('finds the question from the session running the mission', () => {
    const mine = question('3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b');

    expect(Missions.running().openQuestion([question('other'), mine])).toBe(
      mine,
    );
  });

  it('finds none when the viewer holds no question from that session', () => {
    expect(Missions.running().openQuestion([question('other')])).toBeNull();
  });
});

describe('ObjectiveMission references across repositories', () => {
  const ticket = (id: string) =>
    SampleMissions.item({ id, action: 'human', epicId: id });

  it('names a ticket of another repository by its repository, and one of its own by number, keeping rows apart by id', () => {
    const report = SampleMissions.running({
      next: [],
      counts: { ...SampleMissions.running().status.counts, awaitingHuman: 2 },
      awaitingHuman: [ticket('orchard/sync#9'), ticket('acme/api#9')],
    });

    expect(new ObjectiveMission({ report }).waiting).toEqual([
      {
        id: 'orchard/sync#9',
        reference: '#9',
        title: 'Ticket orchard/sync#9',
        reasons: [],
      },
      {
        id: 'acme/api#9',
        reference: 'api#9',
        title: 'Ticket acme/api#9',
        reasons: [],
      },
    ]);
  });

  it('names a qualified epic by its repository too', () => {
    const report = SampleMissions.running({
      scope: { kind: 'epic', id: 'acme/api#2', title: 'API' },
    });

    expect(new ObjectiveMission({ report }).epic).toBe('Epic api#2 API');
  });
});

describe('ObjectiveMission health', () => {
  it('derives health from the received time and the stored go-ahead', () => {
    const report = SampleMissions.running();
    report.status.run = {
      goAhead: {
        givenAt: '2026-12-05T08:00:00Z',
        trustedLogins: [],
        baseBranch: 'main',
        bases: {},
        subset: null,
      },
      settled: [],
    };
    const mission = new ObjectiveMission({ report });
    const later = new Date(report.receivedAt.getTime() + 4 * 60_000);

    expect(mission.health.stateAt(later).status).toBe('silent');
    expect(mission.health.stateAt(later).goAheadAgo).toBe('2 hours ago');
  });
});

describe('ObjectiveMission waiting reasons', () => {
  it('carries each reason of a waiting ticket in words, in the order reported', () => {
    const report = SampleMissions.running();
    const [item] = report.status.awaitingHuman;
    const withLimit = SampleMissions.running({
      awaitingHuman: [
        {
          ...SampleMissions.item({ id: '45', action: 'human' }),
          reasons: [
            ...(item?.reasons ?? []),
            { code: 'reviewer-usage-limit', detail: 'resets 07:00 UTC' },
          ],
        },
      ],
    });

    expect(
      new ObjectiveMission({ report: withLimit }).waiting[0]?.reasons,
    ).toEqual([
      'Approve the merge',
      'Review bot usage limit, resets 07:00 UTC',
    ]);
  });
});
