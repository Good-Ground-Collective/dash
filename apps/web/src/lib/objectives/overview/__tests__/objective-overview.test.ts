import { describe, expect, it } from 'vitest';
import type { EpicObjective, EpicTask } from '#lib/api/objectives-contracts.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { ObjectiveOverview } from '#lib/objectives/overview/objective-overview.ts';

/** Epics of one GitHub repository, told apart by issue number. */
class Epics {
  static url(issue: number): string {
    return `https://github.com/acme-labs/api/issues/${String(issue)}`;
  }

  static tasks(count: number): EpicObjective['tasks'] {
    const urls = Array.from({ length: count }, (_, index) =>
      Epics.url(100 + index),
    );
    return {
      items: urls.slice(0, 25).map((url, index): EpicTask => ({
        id: `I_${String(index)}`,
        title: `Ticket ${String(index)}`,
        url,
        state: 'open',
        statusName: 'To do',
        stage: 'todo',
        assignees: [],
      })),
      total: count,
      urls,
    };
  }

  static wontDo(issue: number, total: number): EpicObjective {
    const tasks = Epics.tasks(total);

    return Epics.of(issue, 0, total, {
      progress: { source: 'none' },
      tasks: {
        ...tasks,
        items: tasks.items.map((task) => ({
          ...task,
          statusName: 'Won’t Do',
          stage: 'wont_do',
        })),
      },
    });
  }

  static of(
    issue: number,
    done: number,
    total: number,
    overrides: Partial<EpicObjective> = {},
  ): EpicObjective {
    return SampleObjectives.epic({
      id: `E_${String(issue)}`,
      title: `Epic ${String(issue)}`,
      url: Epics.url(issue),
      progress:
        total === 0
          ? { source: 'none' }
          : { source: 'tracker', done, review: 0, doing: 0, total },
      tasks: Epics.tasks(total),
      ...overrides,
    });
  }
}

const initiative = SampleObjectives.initiative({
  epics: [
    Epics.of(10, 3, 3),
    Epics.of(11, 1, 4),
    Epics.of(14, 0, 0),
    Epics.of(12, 0, 2),
  ],
});

describe('ObjectiveOverview epics', () => {
  it('keeps the initiative’s order, with the mission’s epic Now and the first unfinished after it Next', () => {
    const overview = new ObjectiveOverview({
      objective: initiative,
      mission: SampleMissions.initiative(),
    });

    expect(
      overview.epics?.map(({ ref, stateLabel, count }) => [
        ref,
        stateLabel,
        count,
      ]),
    ).toEqual([
      ['#10', 'Done', '3 of 3'],
      ['#11', 'Now', '1 of 4'],
      ['#14', 'Not broken down', '0 of 0'],
      ['#12', 'Next', '0 of 2'],
    ]);
    expect(overview.current).toBe('Epic 11 · Wave 1');
  });

  it('calls the first unfinished epic Next and the rest Later with no mission', () => {
    const overview = new ObjectiveOverview({ objective: initiative });

    expect(overview.epics?.map(({ state }) => state)).toEqual([
      'done',
      'next',
      'empty',
      'later',
    ]);
    expect(overview.current).toBeNull();
    expect(overview.tickets).toBeNull();
  });

  it('names a Jira epic by its key', () => {
    const overview = new ObjectiveOverview({
      objective: SampleObjectives.initiative({
        provider: 'jira',
        epics: [
          Epics.of(1, 0, 1, {
            provider: 'jira',
            url: 'https://acme.atlassian.net/browse/WEB-KEY',
          }),
        ],
      }),
    });

    expect(overview.epics?.[0]?.ref).toBe('WEB-KEY');
  });

  it('lists the tickets Mission Control sent and counts the rest', () => {
    const overview = new ObjectiveOverview({
      objective: SampleObjectives.initiative({ epics: [Epics.of(10, 0, 30)] }),
    });

    const row = overview.epics?.[0];
    expect(row?.tickets).toHaveLength(25);
    expect(row?.moreCount).toBe(5);
    expect(row?.moreHref).toBe(Epics.url(10));
    expect(overview.incomplete).toEqual([]);
  });
});

describe('ObjectiveOverview epics without tracker progress', () => {
  const rowOf = (epic: EpicObjective) =>
    new ObjectiveOverview({
      objective: SampleObjectives.initiative({ epics: [epic] }),
    }).epics?.[0];

  it('leaves an epic with no tickets empty, whatever percent was set by hand', () => {
    const row = rowOf(
      Epics.of(10, 0, 0, { progress: { source: 'manual', percent: 100 } }),
    );

    expect(row).toMatchObject({ state: 'empty', count: '0 of 0' });
    expect(row?.progress?.segments ?? []).toEqual([]);
  });

  it('marks an all Won’t do epic done while counting none of its tickets', () => {
    const row = rowOf(Epics.wontDo(10, 30));

    expect(row).toMatchObject({ state: 'done', count: '0 of 0' });
    expect(row?.progress?.segments ?? []).toEqual([]);
  });

  it('passes over an epic with only Won’t do tickets when choosing Next', () => {
    const overview = new ObjectiveOverview({
      objective: SampleObjectives.initiative({
        epics: [Epics.wontDo(10, 2), Epics.of(11, 0, 2)],
      }),
    });

    expect(overview.epics?.map(({ state }) => state)).toEqual(['done', 'next']);
  });
});

describe('ObjectiveOverview more link', () => {
  it('names the tickets, their epic among several, and the tracker', () => {
    const rows = new ObjectiveOverview({
      objective: SampleObjectives.initiative({ epics: [Epics.of(10, 0, 30)] }),
    });
    const page = new ObjectiveOverview({ objective: Epics.of(10, 0, 26) });

    expect(rows.epics?.[0]?.moreName).toBe(
      '5 more tickets in Epic 10, opens in the tracker',
    );
    expect(page.tickets?.moreName).toBe('1 more ticket, opens in the tracker');
  });
});

describe('ObjectiveOverview on an epic’s page', () => {
  it.each([
    ['an epic', Epics.of(10, 0, 2)],
    [
      'a standalone epic',
      SampleObjectives.initiative({
        epics: [],
        standalone: true,
        tasks: Epics.tasks(2),
      }),
    ],
  ])('lists the tickets of %s instead of epics', (_, objective) => {
    const overview = new ObjectiveOverview({ objective });

    expect(overview.epics).toBeNull();
    expect(overview.tickets?.tickets.map(({ title }) => title)).toEqual([
      'Ticket 0',
      'Ticket 1',
    ]);
  });

  it('names the running mission’s wave', () => {
    const overview = new ObjectiveOverview({
      objective: Epics.of(41, 0, 2),
      mission: SampleMissions.running(),
    });

    expect(overview.current).toBe('Wave 1');
  });

  it('names nothing once the mission is complete', () => {
    const overview = new ObjectiveOverview({
      objective: Epics.of(41, 0, 2),
      mission: SampleMissions.running({ complete: true }),
    });

    expect(overview.current).toBeNull();
  });
});

describe('ObjectiveOverview incomplete epics', () => {
  const notices = (objective: EpicObjective, truncated: boolean): string[] =>
    new ObjectiveOverview({ objective, truncated }).incomplete.map(
      ({ notice }) => notice,
    );

  it('says how many tickets Dash has read of an epic a capped read cut', () => {
    expect(notices(Epics.of(10, 0, 50), true)).toEqual([
      'Dash has read 50 tickets in Epic 10, so this list may be incomplete',
    ]);
  });

  it('flags a GitHub epic that filled the cap of a capped read, and no smaller one', () => {
    expect(notices(Epics.of(10, 0, 50), true)).toHaveLength(1);
    expect(notices(Epics.of(10, 0, 49), true)).toEqual([]);
    expect(notices(Epics.of(10, 0, 50), false)).toEqual([]);
  });

  it('flags any Jira epic with tickets when the read was capped', () => {
    const jira = (count: number) =>
      Epics.of(10, 0, count, { provider: 'jira' });

    expect(notices(jira(1), true)).toEqual([
      'Dash has read 1 ticket in Epic 10, so this list may be incomplete',
    ]);
    expect(notices(jira(0), true)).toEqual([]);
  });
});

describe('ObjectiveOverview incomplete notices', () => {
  const capped = SampleObjectives.initiative({ epics: [Epics.of(10, 0, 50)] });

  it('says what the attention read says, in place of its own judgement', () => {
    const overview = new ObjectiveOverview({
      objective: capped,
      truncated: true,
      attention: {
        items: [],
        incomplete: [{ epicId: 'E_9', epicTitle: 'Billing', read: 1 }],
      },
    });

    expect(overview.incomplete).toEqual([
      {
        id: 'E_9',
        notice:
          'Dash has read 1 ticket in Billing, so this list may be incomplete',
      },
    ]);
  });

  it('judges from the capped read when the attention read failed', () => {
    const overview = new ObjectiveOverview({
      objective: capped,
      truncated: true,
      attention: null,
    });

    expect(overview.attention).toEqual([]);
    expect(overview.incomplete.map(({ id }) => id)).toEqual(['E_10']);
  });
});
