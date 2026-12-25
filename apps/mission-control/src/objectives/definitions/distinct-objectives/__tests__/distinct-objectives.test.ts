import { describe, expect, it } from 'vitest';

import { DistinctObjectives } from '#src/objectives/definitions/distinct-objectives/distinct-objectives.ts';

/** One connection's records by node id, with a ticket and its activity under each epic. */
class Held {
  static connection(props: {
    site?: string;
    provider?: string;
    lastError?: string | undefined;
    initiatives?: string[];
    epics?: string[];
    /** `[initiative, epic]` pairs. */
    placements?: [string, string][];
  }) {
    const epics = props.epics ?? [];
    return {
      provider: props.provider ?? 'jira',
      site: props.site ?? 'acme.atlassian.net',
      lastError: props.lastError ?? null,
      records: {
        initiatives: (props.initiatives ?? []).map((nodeId) => ({ nodeId })),
        epics: epics.map((nodeId) => ({ nodeId })),
        placements: (props.placements ?? []).map(
          ([initiativeNodeId, epicNodeId]) => ({
            initiativeNodeId,
            epicNodeId,
          }),
        ),
        tickets: epics.map((epicNodeId) => ({
          nodeId: `ticket-of-${epicNodeId}`,
          epicNodeId,
          position: 0,
          assignees: [],
          title: 'Ticket',
          url: 'https://acme.atlassian.net/browse/APP-1',
          state: 'open' as const,
          statusName: 'To do',
          stage: 'todo' as const,
          priority: null,
          lastActivityAt: '2026-12-01T00:00:00Z',
        })),
        activity: epics.map((epicNodeId) => ({
          ticketNodeId: `ticket-of-${epicNodeId}`,
          kind: 'commented' as const,
          occurredAt: '2026-12-01T00:00:00Z',
          actor: null,
          url: 'https://acme.atlassian.net/browse/APP-1',
        })),
      },
    };
  }

  static distinct(connections: ReturnType<typeof Held.connection>[]) {
    return DistinctObjectives.of(connections).map(({ records }) => ({
      initiatives: records.initiatives.map(({ nodeId }) => nodeId),
      epics: records.epics.map(({ nodeId }) => nodeId),
      placements: records.placements.map(({ initiativeNodeId, epicNodeId }) => [
        initiativeNodeId,
        epicNodeId,
      ]),
      activity: records.activity.map(({ ticketNodeId }) => ticketNodeId),
      tickets: records.tickets.length,
    }));
  }
}

const nothing = { initiatives: [], epics: [], placements: [], activity: [] };

describe('DistinctObjectives', () => {
  it('drops an initiative an earlier connection holds, with its placements, and keeps the connection', () => {
    const both = Held.connection({
      initiatives: ['I1'],
      epics: ['E1'],
      placements: [['I1', 'E1']],
    });

    const [, second] = Held.distinct([both, both]);

    expect(second).toEqual({ ...nothing, tickets: 1 });
  });

  it('keeps an epic placed in an initiative its connection keeps, though another holds it', () => {
    const [first, second] = Held.distinct([
      Held.connection({
        initiatives: ['I1'],
        epics: ['E1'],
        placements: [['I1', 'E1']],
      }),
      Held.connection({
        initiatives: ['I2'],
        epics: ['E1'],
        placements: [['I2', 'E1']],
      }),
    ]);

    expect([first?.epics, second?.epics]).toEqual([['E1'], ['E1']]);
  });
});

describe('DistinctObjectives choosing the copy of an initiative', () => {
  const withEpics = (epics: string[], lastError?: string) =>
    Held.connection({
      initiatives: ['I1'],
      epics,
      placements: epics.map((epic) => ['I1', epic]),
      lastError,
    });

  it('takes a later copy that holds more of its epics, so they keep their parent', () => {
    const [first, second] = Held.distinct([withEpics([]), withEpics(['E1'])]);

    expect(first).toEqual({ ...nothing, tickets: 0 });
    expect(second).toMatchObject({
      initiatives: ['I1'],
      epics: ['E1'],
      placements: [['I1', 'E1']],
    });
  });

  it('counts only the placed epics the connection holds', () => {
    const [first, second] = Held.distinct([
      withEpics(['E1']),
      Held.connection({
        initiatives: ['I1'],
        placements: [
          ['I1', 'E2'],
          ['I1', 'E3'],
        ],
      }),
    ]);

    expect(first?.initiatives).toEqual(['I1']);
    expect(second?.initiatives).toEqual([]);
  });

  it.each([
    ['before', [withEpics(['E1', 'E2'], 'Unauthorized'), withEpics([])]],
    ['after', [withEpics([]), withEpics(['E1', 'E2'], 'Unauthorized')]],
  ])(
    'never takes a failing copy with more epics, %s the working one',
    (_order, connections) => {
      const distinct = Held.distinct(connections);

      expect(distinct.map(({ initiatives }) => initiatives).toSorted()).toEqual(
        [[], ['I1']],
      );
      expect(
        distinct.find(({ initiatives }) => initiatives.length > 0)?.epics,
      ).toEqual([]);
    },
  );

  it('lists standalone the epics only the losing copy holds', () => {
    const [first, second] = Held.distinct([
      withEpics(['E1']),
      withEpics(['E2']),
    ]);

    expect(first?.placements).toEqual([['I1', 'E1']]);
    expect(second).toMatchObject({
      initiatives: [],
      epics: ['E2'],
      placements: [],
    });
  });
});

describe('DistinctObjectives over epics with no initiative kept', () => {
  it('drops a standalone epic that a later connection keeps placed', () => {
    const [first, second] = Held.distinct([
      Held.connection({ epics: ['E1'] }),
      Held.connection({
        initiatives: ['I1'],
        epics: ['E1'],
        placements: [['I1', 'E1']],
      }),
    ]);

    expect(first).toEqual({ ...nothing, tickets: 1 });
    expect(second?.epics).toEqual(['E1']);
  });

  it('keeps a standalone epic only in the first connection that holds it', () => {
    const standalone = Held.connection({ epics: ['E1'] });

    const [first, second] = Held.distinct([standalone, standalone]);

    expect(first?.epics).toEqual(['E1']);
    expect(second).toEqual({ ...nothing, tickets: 1 });
  });

  it('keeps standalone an epic that lost its placement and is held nowhere else', () => {
    const [, second] = Held.distinct([
      Held.connection({
        initiatives: ['I1'],
        epics: ['E1'],
        placements: [['I1', 'E1']],
      }),
      Held.connection({
        initiatives: ['I1'],
        epics: ['E2'],
        placements: [['I1', 'E2']],
      }),
    ]);

    expect(second).toMatchObject({
      initiatives: [],
      epics: ['E2'],
      placements: [],
      activity: ['ticket-of-E2'],
    });
  });

  it.each([
    ['two Jira sites', { site: 'other.atlassian.net' }],
    ['two providers', { provider: 'github' }],
  ])('tells the same ids apart across %s', (_label, elsewhere) => {
    const shared = { initiatives: ['10001'], epics: ['10002'] };

    const distinct = Held.distinct([
      Held.connection(shared),
      Held.connection({ ...shared, ...elsewhere }),
    ]);

    expect(
      distinct.map(({ initiatives, epics }) => [initiatives, epics]),
    ).toEqual([
      [['10001'], ['10002']],
      [['10001'], ['10002']],
    ]);
  });
});
