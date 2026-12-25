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

describe('ObjectiveOverview.truncatedRead', () => {
  it.each([
    ['its own capped', 'c-acme', true, true],
    ['its own whole', 'c-acme', false, false],
    ['another capped', 'c-other', true, false],
  ])('reads %s connection', (_, id, truncated, wanted) => {
    expect(
      ObjectiveOverview.truncatedRead({
        connections: [SampleObjectives.connection({ id, truncated })],
        objective: Epics.of(10, 0, 1),
      }),
    ).toBe(wanted);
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

    expect(overview.current).toMatch(/^Wave \d+$/u);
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
