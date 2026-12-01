import { describe, expect, it } from 'vitest';
import type {
  EpicObjective,
  InitiativeObjective,
} from '#lib/api/objectives-contracts.ts';
import { ObjectiveFacets } from '#lib/objectives/facets/objective-facets.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';

class Facets {
  static at(
    href: string,
    overrides: { providers?: string[]; now?: Date; timeZone?: string } = {},
  ): ObjectiveFacets {
    return new ObjectiveFacets({
      url: new URL(href, 'http://localhost'),
      providers: overrides.providers ?? ['github'],
      timeZone: overrides.timeZone ?? 'UTC',
      now: overrides.now ?? new Date('2026-12-02T12:00:00Z'),
    });
  }

  static epic(
    id: string,
    priority: 'P1' | 'P2' | null,
    dueDate: string | null,
  ): EpicObjective {
    return SampleObjectives.epic({
      id,
      priority:
        priority === null ? null : { value: priority, source: 'tracker' },
      dueDate: dueDate === null ? null : { value: dueDate, source: 'tracker' },
    });
  }

  static ids(
    facets: ObjectiveFacets,
    ...initiatives: InitiativeObjective[]
  ): [string, string[]][] {
    return facets
      .apply(initiatives)
      .map((initiative) => [
        initiative.id,
        initiative.epics.map(({ id }) => id),
      ]);
  }

  static launch(): InitiativeObjective {
    return SampleObjectives.initiative({
      id: 'launch',
      priority: null,
      dueDate: null,
      epics: [
        Facets.epic('e-p1-late', 'P1', '2026-12-30'),
        Facets.epic('e-p2-overdue', 'P2', '2026-11-30'),
        Facets.epic('e-none', null, null),
      ],
    });
  }
}

describe('ObjectiveFacets links', () => {
  it('keep an empty param when the page remembers its filter, so clearing it is remembered too', () => {
    const facets = new ObjectiveFacets({
      url: new URL('/objectives?priority=P1', 'http://localhost'),
      providers: ['github'],
      timeZone: 'UTC',
      now: new Date('2026-12-02T12:00:00Z'),
      remembers: true,
    });

    const p1 = facets.groups
      .find(({ name }) => name === 'priority')
      ?.options.find(({ value }) => value === 'P1');

    expect(p1?.href).toBe('/objectives?priority=');
  });
});

describe('ObjectiveFacets parsing', () => {
  it('reads each facet from its own parameter and ignores unknown values', () => {
    const facets = Facets.at('/?priority=P2,bogus,P1&due=week,never&source=x');

    expect(facets.priorities).toEqual(['P1', 'P2']);
    expect(facets.dues).toEqual(['week']);
    expect(facets.sources).toEqual([]);
    expect(facets.inUse).toBe(true);
    expect(Facets.at('/').inUse).toBe(false);
  });

  it('toggles one value, keeping the rest of the query', () => {
    const groups = Facets.at('/objectives?show=done&priority=P1').groups;
    const priority = groups.find(({ name }) => name === 'priority');

    expect(
      priority?.options.map(({ value, href, shown }) => [value, href, shown]),
    ).toEqual([
      ['P1', '/objectives?show=done', true],
      ['P2', '/objectives?show=done&priority=P1%2CP2', false],
      ['P3', '/objectives?show=done&priority=P1%2CP3', false],
      ['none', '/objectives?show=done&priority=P1%2Cnone', false],
    ]);
  });

  it('offers the source facet only with more than one provider', () => {
    expect(Facets.at('/').groups.map(({ name }) => name)).toEqual([
      'priority',
      'due',
    ]);

    const both = Facets.at('/?source=jira', { providers: ['jira', 'github'] });
    expect(both.groups.map(({ name }) => name)).toEqual([
      'source',
      'priority',
      'due',
    ]);
    expect(both.groups[0]?.options.map(({ label }) => label)).toEqual([
      'GitHub',
      'Jira',
    ]);
    expect(both.sources).toEqual(['jira']);
  });

  it('ignores a source in the URL while there is only one provider', () => {
    const facets = Facets.at('/?source=jira');

    expect(facets.sources).toEqual([]);
    expect(facets.inUse).toBe(false);
  });

  it('names the facets in use', () => {
    expect(Facets.at('/?priority=P1,none&due=overdue').activeLabels).toEqual([
      'Priority: P1, No priority',
      'Due: Overdue',
    ]);
  });
});

describe('ObjectiveFacets.apply', () => {
  it('keeps everything when no facet is in use', () => {
    expect(Facets.ids(Facets.at('/'), Facets.launch())).toEqual([
      ['launch', ['e-p1-late', 'e-p2-overdue', 'e-none']],
    ]);
  });

  it('filters by priority, with “none” for no priority', () => {
    expect(Facets.ids(Facets.at('/?priority=P2'), Facets.launch())).toEqual([
      ['launch', ['e-p2-overdue']],
    ]);
    expect(Facets.ids(Facets.at('/?priority=none'), Facets.launch())).toEqual([
      ['launch', ['e-none']],
    ]);
  });

  it('filters by due bucket', () => {
    expect(Facets.ids(Facets.at('/?due=overdue'), Facets.launch())).toEqual([
      ['launch', ['e-p2-overdue']],
    ]);
    expect(Facets.ids(Facets.at('/?due=later'), Facets.launch())).toEqual([
      ['launch', ['e-p1-late']],
    ]);
    expect(Facets.ids(Facets.at('/?due=none'), Facets.launch())).toEqual([
      ['launch', ['e-none']],
    ]);
  });

  it('filters by source', () => {
    const facets = Facets.at('/?source=jira', {
      providers: ['github', 'jira'],
    });
    const ticketed = SampleObjectives.initiative({
      id: 'ticketed',
      provider: 'jira',
      epics: [SampleObjectives.epic({ id: 'j-1', provider: 'jira' })],
    });

    expect(Facets.ids(facets, Facets.launch(), ticketed)).toEqual([
      ['ticketed', ['j-1']],
    ]);
  });
});

describe('ObjectiveFacets.apply across facets', () => {
  it('requires every facet in use and any value within one', () => {
    expect(
      Facets.ids(Facets.at('/?priority=P1,P2&due=overdue'), Facets.launch()),
    ).toEqual([['launch', ['e-p2-overdue']]]);
    expect(
      Facets.ids(Facets.at('/?priority=P1&due=overdue'), Facets.launch()),
    ).toEqual([]);
  });

  it('keeps an initiative that matches itself even when no epic does', () => {
    const urgent = SampleObjectives.initiative({
      id: 'urgent',
      priority: { value: 'P1', source: 'tracker' },
      epics: [Facets.epic('e-1', 'P2', null)],
    });

    expect(Facets.ids(Facets.at('/?priority=P1'), urgent)).toEqual([
      ['urgent', []],
    ]);
  });

  it('judges overdue and this week by the person’s day, not the server’s', () => {
    const now = new Date('2026-12-02T03:30:00Z');
    const due = SampleObjectives.initiative({
      id: 'due',
      dueDate: { value: '2026-12-01', source: 'tracker' },
      epics: [],
    });
    const at = (query: string, timeZone: string) =>
      Facets.ids(Facets.at(query, { now, timeZone }), due);

    expect(at('/?due=overdue', 'UTC')).toEqual([['due', []]]);
    expect(at('/?due=overdue', 'America/Los_Angeles')).toEqual([]);
    expect(at('/?due=week', 'America/Los_Angeles')).toEqual([['due', []]]);
  });
});
