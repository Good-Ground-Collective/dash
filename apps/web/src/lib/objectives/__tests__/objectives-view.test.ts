import { describe, expect, it } from 'vitest';
import type { Objectives } from '#lib/api/objectives-contracts.ts';
import { ObjectiveFacets } from '#lib/objectives/facets/objective-facets.ts';
import { ObjectivesView } from '#lib/objectives/objectives-view.ts';
import { SampleObjectives } from './support/sample-objectives.ts';

class View {
  static of(props: {
    objectives: Objectives;
    githubConnected?: boolean;
    anyInitiative?: boolean;
  }): ObjectivesView {
    return new ObjectivesView({
      state: {
        status: 'loaded',
        objectives: props.objectives,
        githubConnected: props.githubConnected ?? true,
        anyInitiative:
          props.anyInitiative ?? props.objectives.initiatives.length > 0,
      },
    });
  }
}

describe('ObjectivesView.status', () => {
  it('is ready with initiatives, keeping Mission Control’s order', () => {
    const view = View.of({
      objectives: SampleObjectives.objectives({
        initiatives: [
          SampleObjectives.initiative({ id: 'B', title: 'B' }),
          SampleObjectives.initiative({ id: 'A', title: 'A' }),
        ],
      }),
    });

    expect(view.status).toBe('ready');
    expect(view.initiatives.map(({ row }) => row.id)).toEqual(['B', 'A']);
    expect(view.initiatives[0]?.epics[0]?.row.id).toBe('E_1');
  });

  it('is not connected with no connection anywhere', () => {
    const view = View.of({
      objectives: { connections: [], initiatives: [] },
      githubConnected: false,
    });

    expect(view.status).toBe('not-connected');
  });

  it('is on its first sync while GitHub is connected but not yet read', () => {
    expect(
      View.of({ objectives: { connections: [], initiatives: [] } }).status,
    ).toBe('first-sync');
    expect(
      View.of({
        objectives: {
          connections: [SampleObjectives.connection({ lastSyncedAt: null })],
          initiatives: [],
        },
      }).status,
    ).toBe('first-sync');
  });
});

describe('ObjectivesView.status without initiatives', () => {
  it('is empty once a read finished or failed and found nothing', () => {
    const view = View.of({
      objectives: {
        connections: [
          SampleObjectives.connection({
            lastSyncedAt: null,
            lastError: 'Dash reads initiatives from an organisation’s tracker.',
          }),
        ],
        initiatives: [],
      },
    });

    expect(view.status).toBe('empty');
  });

  it('is filtered out when initiatives exist but none match', () => {
    const view = View.of({
      objectives: SampleObjectives.objectives({ initiatives: [] }),
      anyInitiative: true,
    });

    expect(view.status).toBe('filtered-out');
  });

  it('is failed when Mission Control didn’t answer', () => {
    const view = new ObjectivesView({ state: { status: 'failed' } });

    expect(view.status).toBe('failed');
    expect(view.initiatives).toEqual([]);
    expect(view.notices).toEqual([]);
  });
});

describe('ObjectivesView.notices of Jira sites', () => {
  it('names the followed Jira keys a site no longer shows, and lets a failed read speak first', () => {
    const view = View.of({
      objectives: SampleObjectives.objectives({
        connections: [
          SampleObjectives.connection({
            id: 'c-jira',
            provider: 'jira',
            accountLogin: 'Ada Example',
            site: 'acme.atlassian.net',
            droppedKeys: ['DL-9', 'DL-10'],
          }),
          SampleObjectives.connection({
            id: 'c-jira-failed',
            provider: 'jira',
            accountLogin: 'Grace Example',
            lastError: 'Jira refused the stored credentials.',
            droppedKeys: ['DL-9'],
          }),
        ],
      }),
    });

    expect(view.notices).toEqual([
      {
        id: 'c-jira',
        login: 'acme.atlassian.net',
        message:
          'Jira no longer shows DL-9, DL-10. They were deleted or hidden from you; unfollow them in Track new.',
      },
      {
        id: 'c-jira-failed',
        login: 'Grace Example',
        message: 'Jira refused the stored credentials.',
      },
    ]);
  });
});

describe('ObjectivesView.initiatives standalone', () => {
  it('passes on whether an epic is listed as an initiative', () => {
    const view = View.of({
      objectives: SampleObjectives.objectives({
        initiatives: [
          SampleObjectives.initiative({ id: 'i-1' }),
          SampleObjectives.initiative({
            id: 'e-1',
            epics: [],
            standalone: true,
          }),
        ],
      }),
    });

    expect(view.initiatives.map(({ standalone }) => standalone)).toEqual([
      false,
      true,
    ]);
  });
});

describe('ObjectivesView.noticeFor', () => {
  it.each([
    ['github', 'GitHub'],
    ['jira', 'Jira'],
  ])('names the %s tracker as %s when keys were dropped', (provider, name) => {
    expect(
      ObjectivesView.noticeFor(
        SampleObjectives.connection({ provider, droppedKeys: ['DL-9'] }),
      ),
    ).toBe(
      `${name} no longer shows DL-9. It was deleted or hidden from you; unfollow it in Track new.`,
    );
  });
});

describe('ObjectivesView.notices', () => {
  it('names each connection whose last read failed or was cut short', () => {
    const view = View.of({
      objectives: SampleObjectives.objectives({
        connections: [
          SampleObjectives.connection(),
          SampleObjectives.connection({
            id: 'c-night',
            accountLogin: 'night-shift',
            lastError: 'GitHub rate-limited the read.',
          }),
          SampleObjectives.connection({
            id: 'c-big',
            accountLogin: 'big-co',
            truncated: true,
          }),
        ],
      }),
    });

    expect(view.notices).toEqual([
      {
        id: 'c-night',
        login: 'night-shift',
        message: 'GitHub rate-limited the read.',
      },
      {
        id: 'c-big',
        login: 'big-co',
        message:
          'This account has more Projects or epics than Dash reads, so only the most recent show.',
      },
    ]);
  });
});

describe('ObjectivesView with facets', () => {
  const facets = (href: string) =>
    new ObjectiveFacets({
      url: new URL(href, 'http://localhost'),
      providers: ['github'],
      timeZone: 'UTC',
      now: new Date('2026-12-02T12:00:00Z'),
    });

  const state = {
    status: 'loaded',
    objectives: SampleObjectives.objectives(),
    githubConnected: true,
    anyInitiative: true,
  } as const;

  it('is filtered out when the facets hide every loaded initiative, and names them', () => {
    const view = new ObjectivesView({ state, facets: facets('/?priority=P3') });

    expect(view.status).toBe('filtered-out');
    expect(view.initiatives).toEqual([]);
    expect(view.activeFilters).toEqual(['Priority: P3']);
  });

  it('names no facets when nothing was loaded for them to hide', () => {
    const view = new ObjectivesView({
      state: {
        status: 'loaded',
        objectives: SampleObjectives.objectives({ initiatives: [] }),
        githubConnected: true,
        anyInitiative: true,
      },
      facets: facets('/?priority=P3'),
    });

    expect(view.status).toBe('filtered-out');
    expect(view.activeFilters).toEqual([]);
  });

  it('lists only what the facets keep', () => {
    const view = new ObjectivesView({ state, facets: facets('/?priority=P1') });

    expect(view.status).toBe('ready');
    expect(view.initiatives.map(({ row }) => row.id)).toEqual(['PVT_1']);
  });

  it('names every tracker the feed came from', () => {
    expect(new ObjectivesView({ state }).providers).toEqual(['github']);
  });
});
