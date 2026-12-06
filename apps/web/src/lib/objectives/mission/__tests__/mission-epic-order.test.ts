import { describe, expect, it } from 'vitest';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

class Launch {
  static epic(issue: number, title: string) {
    return SampleObjectives.epic({
      id: `E_${String(issue)}`,
      title,
      url: `https://github.com/orchard/sync/issues/${String(issue)}`,
    });
  }

  static initiative(extra: ReturnType<typeof Launch.epic>[] = []) {
    return SampleObjectives.initiative({
      epics: [
        Launch.epic(10, 'Sign-in'),
        Launch.epic(11, 'Sync queue'),
        Launch.epic(12, 'Billing'),
        Launch.epic(13, 'Docs'),
        ...extra,
      ],
    });
  }

  static mission(extra: ReturnType<typeof Launch.epic>[] = []) {
    return new ObjectiveMission({
      report: SampleMissions.initiative(),
      initiative: Launch.initiative(extra),
    });
  }
}

describe('ObjectiveMission epic order', () => {
  it('names the initiative rather than an epic', () => {
    expect(Launch.mission().epic).toBe('Initiative Launch');
  });

  it('lists the epics in the initiative order as Done, Now, Next and Later, then an unknown epic', () => {
    expect(
      Launch.mission().epicOrder.map(({ key, label }) => [key, label]),
    ).toEqual([
      ['10', 'Done'],
      ['11', 'Now'],
      ['12', 'Next'],
      ['13', 'Later'],
      ['99', 'Later'],
    ]);
  });

  it('links each known epic to its objective page and shows its done count', () => {
    const [done, now, , , unknown] = Launch.mission().epicOrder;

    expect(done).toMatchObject({
      href: '/objectives/E_10',
      title: 'Sign-in',
      detail: '2 of 2 done',
    });
    expect(now).toMatchObject({
      href: '/objectives/E_11',
      detail: '1 of 3 done',
    });
    expect(unknown).toMatchObject({
      href: null,
      title: null,
      reference: '#99',
    });
  });

  it('lists an epic Dash knows but the status has no tickets for as Later', () => {
    const row = Launch.mission([Launch.epic(14, 'Partners')]).epicOrder.find(
      ({ key }) => key === '14',
    );

    expect(row).toMatchObject({
      label: 'Later',
      detail: 'No tickets in the mission',
    });
  });

  it('has no epic order for an epic mission, or without the initiative', () => {
    const running = new ObjectiveMission({ report: SampleMissions.running() });
    const bare = new ObjectiveMission({ report: SampleMissions.initiative() });

    expect([running.epicOrder, bare.epicOrder]).toEqual([[], []]);
  });
});

describe('ObjectiveMission over an initiative', () => {
  it('expands only the Now epic to its own waves', () => {
    const [done, now, next, later, unknown] = Launch.mission().epicOrder;

    expect(now?.waves.map(({ number, label }) => [number, label])).toEqual([
      [0, 'Done'],
      [1, 'Now'],
      [2, 'Blocked'],
    ]);
    expect(
      [done, next, later, unknown].map((row) => row?.waves.length),
    ).toEqual([0, 0, 0, 0]);
  });

  it('keeps buckets, next actions and pull requests across the whole initiative', () => {
    const whole = Launch.mission();

    expect(whole.buckets.map(({ count }) => count)).toEqual([1, 0, 1, 0, 3, 3]);
    expect(whole.pulls.map(({ number }) => number)).toEqual([
      200, 201, 210, 211,
    ]);
    expect(whole.next.map(({ action }) => action)).toEqual(['merge', 'start']);
  });
});
