import { describe, expect, it } from 'vitest';

import type { TicketRecord } from '#src/objectives/contracts/objective-records.ts';
import { AttentionRules } from '#src/objectives/services/objective-attention/attention-rules.ts';

/** A Thursday. */
const now = new Date('2026-11-26T12:00:00Z');

const quiet = '2026-11-23T09:00:00.000Z';

/** Tickets numbered `T1` and up in epic E1, with the blocked-by pairs a test names. */
class Stored {
  static ticket(
    number: number,
    overrides: Partial<TicketRecord> = {},
  ): TicketRecord {
    return {
      nodeId: `T${String(number)}`,
      epicNodeId: 'E1',
      position: number,
      title: `Ticket ${String(number)}`,
      url: `https://github.com/acme/app/issues/${String(number)}`,
      state: 'open',
      statusName: 'To do',
      stage: 'todo',
      priority: null,
      priorityRaw: null,
      priorityFieldId: null,
      sandbox: null,
      scopeKey: null,
      statusLabels: null,
      projectStatus: null,
      statusCategory: null,
      assignees: [],
      dueDate: null,
      lastActivityAt: '2026-11-25T09:00:00.000Z',
      ...overrides,
    };
  }

  static items(
    tickets: TicketRecord[],
    props: {
      blockedBy?: [number, number][];
      timeZone?: string;
      epics?: { id: string; title: string }[];
    } = {},
  ) {
    return AttentionRules.items({
      epics: props.epics ?? [{ id: 'E1', title: 'Epic one' }],
      tickets,
      edges: (props.blockedBy ?? []).map(([blocked, blocker]) => ({
        ticketNodeId: `T${String(blocked)}`,
        blockedByNodeId: `T${String(blocker)}`,
      })),
      now,
      timeZone: props.timeZone ?? 'UTC',
    });
  }

  static listed(result: ReturnType<typeof Stored.items>) {
    return result.map(({ ticket: { id }, reasons }) => [
      id,
      reasons.map(({ kind }) => kind),
    ]);
  }
}

describe('AttentionRules blocked', () => {
  it('names the unfinished blockers, with each ticket’s ref and epic', () => {
    expect(
      Stored.items([Stored.ticket(1), Stored.ticket(2)], {
        blockedBy: [
          [1, 2],
          [1, 99],
        ],
      }),
    ).toEqual([
      {
        ticket: {
          id: 'T1',
          title: 'Ticket 1',
          url: 'https://github.com/acme/app/issues/1',
          ref: 'acme/app#1',
          epicId: 'E1',
          epicTitle: 'Epic one',
        },
        reasons: [
          {
            kind: 'blocked',
            by: [{ id: 'T2', ref: 'acme/app#2', title: 'Ticket 2' }],
          },
        ],
      },
    ]);
  });

  it.each(['done', 'wont_do'] as const)(
    'does not count a blocker in %s',
    (stage) => {
      expect(
        Stored.items([Stored.ticket(1), Stored.ticket(2, { stage })], {
          blockedBy: [[1, 2]],
        }),
      ).toEqual([]);
    },
  );

  it('counts a blocker outside the objective', () => {
    const result = Stored.items(
      [Stored.ticket(1), Stored.ticket(2, { epicNodeId: 'E_other' })],
      { blockedBy: [[1, 2]] },
    );

    expect(Stored.listed(result)).toEqual([['T1', ['blocked']]]);
  });
});

describe('AttentionRules overdue', () => {
  it('counts the days past a due date before today', () => {
    expect(
      Stored.items([Stored.ticket(1, { dueDate: '2026-11-24' })])[0]?.reasons,
    ).toEqual([{ kind: 'overdue', dueDate: '2026-11-24', days: 2 }]);
  });

  it('is not overdue on the day it is due', () => {
    expect(Stored.items([Stored.ticket(1, { dueDate: '2026-11-26' })])).toEqual(
      [],
    );
  });

  it('takes today from the person’s time zone', () => {
    const due = [Stored.ticket(1, { dueDate: '2026-11-26' })];

    expect(
      Stored.listed(Stored.items(due, { timeZone: 'Pacific/Kiritimati' })),
    ).toEqual([['T1', ['overdue']]]);
    expect(Stored.items(due, { timeZone: 'America/New_York' })).toEqual([]);
  });

  it.each([
    ['done', { stage: 'done' }],
    ['won’t do', { stage: 'wont_do' }],
    ['closed', { state: 'closed' }],
  ] as const)('never lists a ticket that is %s', (_label, finished) => {
    const stuck = Stored.ticket(1, {
      dueDate: '2026-01-01',
      lastActivityAt: '2026-01-01T00:00:00.000Z',
      ...finished,
    });

    expect(
      Stored.items([stuck, Stored.ticket(2)], { blockedBy: [[1, 2]] }),
    ).toEqual([]);
  });
});

describe('AttentionRules idle', () => {
  it.each(['doing', 'review', 'verification'] as const)(
    'lists a ticket in %s after 3 working days',
    (stage) => {
      expect(
        Stored.items([Stored.ticket(1, { stage, lastActivityAt: quiet })])[0]
          ?.reasons,
      ).toEqual([{ kind: 'idle', since: quiet, workingDays: 3 }]);
    },
  );

  it('leaves out one updated 2 working days ago, or not started', () => {
    expect(
      Stored.items([
        Stored.ticket(1, {
          stage: 'doing',
          lastActivityAt: '2026-11-24T09:00:00.000Z',
        }),
        Stored.ticket(2, { stage: 'todo', lastActivityAt: quiet }),
      ]),
    ).toEqual([]);
  });
});

describe('AttentionRules ordering', () => {
  it('lists blocked, then overdue, then idle, then by epic and position', () => {
    const idle = { stage: 'doing', lastActivityAt: quiet } as const;
    const late = { dueDate: '2026-11-01' };
    const result = Stored.items(
      [
        Stored.ticket(1, idle),
        Stored.ticket(2, late),
        Stored.ticket(3, { ...late, epicNodeId: 'E2' }),
        Stored.ticket(4, { ...idle, ...late }),
        Stored.ticket(5),
        Stored.ticket(6, { epicNodeId: 'E2' }),
        Stored.ticket(7, { epicNodeId: 'E_other' }),
      ],
      {
        blockedBy: [
          [5, 7],
          [6, 7],
        ],
        epics: [
          { id: 'E2', title: 'Second' },
          { id: 'E1', title: 'First' },
        ],
      },
    );

    expect(Stored.listed(result)).toEqual([
      ['T6', ['blocked']],
      ['T5', ['blocked']],
      ['T3', ['overdue']],
      ['T2', ['overdue']],
      ['T4', ['overdue', 'idle']],
      ['T1', ['idle']],
    ]);
  });
});
