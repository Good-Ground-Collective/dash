import { describe, expect, it } from 'vitest';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

class Launch {
  static epic(
    issue: number,
    title: string,
    overrides: { repo?: string; id?: string; status?: 'done' | 'active' } = {},
  ) {
    return SampleObjectives.epic({
      id: overrides.id ?? `E_${String(issue)}`,
      title,
      url: `https://github.com/${overrides.repo ?? 'orchard/sync'}/issues/${String(issue)}`,
      status: overrides.status ?? 'active',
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
      ['11', 'Now · Wave 1 of 2'],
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

    expect(now?.waves.map(({ title, label }) => [title, label])).toEqual([
      ['Done', '1 ticket'],
      ['Wave 1', 'Now · 0 of 1'],
      ['Wave 2', 'Blocked · 0 of 1'],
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

class Qualified {
  static report(repository: string | null) {
    const base = SampleMissions.initiative();
    const epicIdOf = (epicId: string) =>
      epicId === '99' ? 'Acme/Web#99' : `Orchard/Sync#${epicId}`;
    const qualify = (items: typeof base.status.done) =>
      items.map((item) => ({
        ...item,
        ticket: { ...item.ticket, epicId: epicIdOf(item.ticket.epicId) },
      }));
    const { status } = base;

    return {
      ...base,
      repository,
      status: {
        ...status,
        epicInFlight: epicIdOf('11'),
        startable: qualify(status.startable),
        inFlight: qualify(status.inFlight),
        mergeable: qualify(status.mergeable),
        awaitingHuman: qualify(status.awaitingHuman),
        blocked: qualify(status.blocked),
        done: qualify(status.done),
      },
    };
  }

  static mission(repository: string | null = null) {
    return new ObjectiveMission({
      report: Qualified.report(repository),
      initiative: Launch.initiative(),
    });
  }
}

describe('ObjectiveMission epic order with qualified epic ids', () => {
  it('matches owner/repo#n to the epic whose URL it names, in any letter case, and marks Now', () => {
    expect(
      Qualified.mission().epicOrder.map(({ key, label }) => [key, label]),
    ).toEqual([
      ['10', 'Done'],
      ['11', 'Now · Wave 1 of 2'],
      ['12', 'Next'],
      ['13', 'Later'],
      ['Acme/Web#99', 'Later'],
    ]);
  });

  it('gives the matched epic its tickets and waves', () => {
    const [done, now] = Qualified.mission().epicOrder;

    expect(done).toMatchObject({ total: 2, detail: '2 of 2 done' });
    expect(now).toMatchObject({ total: 3, detail: '1 of 3 done' });
    expect(now?.waves.map(({ number }) => number)).toEqual([null, 1, 2]);
  });

  it('shows an epic of another repository as an untitled row named by its repository', () => {
    const unlisted = Qualified.mission('orchard/sync').epicOrder.at(-1);

    expect(unlisted).toMatchObject({
      href: null,
      title: null,
      reference: 'Web#99',
    });
  });

  it('gives each of two epics numbered alike its own tickets by repository', () => {
    const twins = SampleObjectives.initiative({
      epics: [
        Launch.epic(11, 'Web queue', { id: 'E_b', repo: 'orchard/web' }),
        Launch.epic(11, 'Sync queue', { id: 'E_a', repo: 'orchard/sync' }),
      ],
    });
    const report = Qualified.report('orchard/web');

    const rows = new ObjectiveMission({ report, initiative: twins }).epicOrder;

    expect(
      rows.slice(0, 2).map(({ id, label, total }) => [id, label, total]),
    ).toEqual([
      ['E_b', 'Later', 0],
      ['E_a', 'Now · Wave 1 of 2', 3],
    ]);
  });
});

describe('ObjectiveMission epic order edge cases', () => {
  const twins = () =>
    SampleObjectives.initiative({
      epics: [
        Launch.epic(11, 'Sync queue', { id: 'E_a', repo: 'orchard/sync' }),
        Launch.epic(11, 'Web queue', { id: 'E_b', repo: 'orchard/web' }),
      ],
    });

  it('gives the tickets of two epics numbered alike to the one in the mission repository', () => {
    const report = {
      ...SampleMissions.initiative(),
      repository: 'orchard/web',
    };

    const rows = new ObjectiveMission({ report, initiative: twins() })
      .epicOrder;

    expect(
      rows
        .filter(({ key }) => key === '11')
        .map(({ id, label, total }) => [id, label, total]),
    ).toEqual([
      ['E_a', 'Later', 0],
      ['E_b', 'Now · Wave 1 of 2', 3],
    ]);
    expect(new Set(rows.map(({ id }) => id)).size).toBe(rows.length);
  });

  it('gives them to the first of two alike epics when the repository is unknown', () => {
    const rows = new ObjectiveMission({
      report: SampleMissions.initiative(),
      initiative: twins(),
    }).epicOrder;

    expect(rows.find(({ id }) => id === 'E_a')).toMatchObject({
      label: 'Now · Wave 1 of 2',
      total: 3,
    });
    expect(rows.find(({ id }) => id === 'E_b')).toMatchObject({
      label: 'Later',
      total: 0,
    });
  });
});

describe('ObjectiveMission epics without tickets', () => {
  it('skips an epic with no tickets in the mission when choosing Next', () => {
    const initiative = SampleObjectives.initiative({
      epics: [
        Launch.epic(11, 'Sync queue'),
        Launch.epic(14, 'Partners'),
        Launch.epic(12, 'Billing'),
      ],
    });

    const rows = new ObjectiveMission({
      report: SampleMissions.initiative(),
      initiative,
    }).epicOrder;

    expect(rows.map(({ key, label }) => [key, label])).toEqual([
      ['11', 'Now · Wave 1 of 2'],
      ['14', 'Later'],
      ['12', 'Next'],
      ['10', 'Done'],
      ['13', 'Later'],
      ['99', 'Later'],
    ]);
  });

  it('shows an epic with no tickets in the mission as Done when the tracker closed it', () => {
    const initiative = SampleObjectives.initiative({
      epics: [
        Launch.epic(11, 'Sync queue'),
        Launch.epic(14, 'Partners', { status: 'done' }),
      ],
    });

    const row = new ObjectiveMission({
      report: SampleMissions.initiative(),
      initiative,
    }).epicOrder.find(({ key }) => key === '14');

    expect(row).toMatchObject({ label: 'Done', total: 0 });
  });
});
