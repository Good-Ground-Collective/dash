import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ObjectiveRows } from '#lib/objectives/objective-rows.ts';
import { SampleObjectives } from './support/sample-objectives.ts';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-27T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ObjectiveRows.of', () => {
  it('shows the tracker’s priority, due date and progress, linking to GitHub', () => {
    expect(ObjectiveRows.of(SampleObjectives.epic())).toEqual({
      id: 'E_1',
      title: 'Sign-in with passkeys',
      href: 'https://github.com/acme-labs/api/issues/10',
      status: 'active',
      priority: { label: 'P1', fromDash: false },
      due: { label: 'Due 12 Dec', fromDash: false },
      progress: {
        label: '3 done, 2 open',
        counts: [
          { kind: 'done', count: 3, text: '3' },
          { kind: 'open', count: 2, text: '2' },
        ],
        percent: 60,
        segments: [{ stage: 'done', percent: 60 }],
        fromDash: false,
      },
      ring: {
        state: 'partial',
        arcs: [{ stage: 'done', share: 0.6 }],
        headline: null,
        lines: [
          { kind: 'done', figure: '3', label: 'done' },
          { kind: 'open', figure: '2', label: 'open' },
        ],
        label: '3 done, 2 open',
      },
      hasTrackedWork: true,
      update: null,
      next: null,
      tasks: { items: [], hiddenCount: 0 },
      hints: [],
      dueAfterInitiative: false,
      sourceLabel: 'GitHub',
      labelsEpics: true,
    });
  });

  it('marks values Dash set and adds the year to a date in another year', () => {
    const row = ObjectiveRows.of(
      SampleObjectives.epic({
        priority: { value: 'P3', source: 'dash' },
        dueDate: { value: '2027-01-05', source: 'dash' },
      }),
    );

    expect(row.priority).toEqual({ label: 'P3', fromDash: true });
    expect(row.due).toEqual({ label: 'Due 5 Jan 2027', fromDash: true });
  });
});

describe('ObjectiveRows.of source label', () => {
  it('names the tracker from the objective’s provider, for an epic and an initiative', () => {
    expect(ObjectiveRows.of(SampleObjectives.epic()).sourceLabel).toBe(
      'GitHub',
    );
    expect(
      ObjectiveRows.of(SampleObjectives.initiative({ provider: 'jira' }))
        .sourceLabel,
    ).toBe('Jira');
    expect(
      ObjectiveRows.of(SampleObjectives.epic({ provider: 'jira' })).sourceLabel,
    ).toBe('Jira');
  });
});

describe('ObjectiveRows.of epic labelling', () => {
  it('says GitHub rows label epics and Jira rows do not', () => {
    expect(ObjectiveRows.of(SampleObjectives.initiative()).labelsEpics).toBe(
      true,
    );
    expect(
      ObjectiveRows.of(SampleObjectives.initiative({ provider: 'jira' }))
        .labelsEpics,
    ).toBe(false);
  });
});

describe('ObjectiveRows.of flags and links', () => {
  it('flags an epic due after its initiative and names the hints the ring does not already say', () => {
    const row = ObjectiveRows.of(
      SampleObjectives.epic({
        dueAfterInitiative: true,
        hints: ['all_tickets_closed', 'no_recent_activity'],
      }),
    );

    expect(row.dueAfterInitiative).toBe(true);
    expect(row.hints).toEqual(['No activity in 14 days']);
  });

  it('never flags an initiative as due after itself', () => {
    const row = ObjectiveRows.of(
      SampleObjectives.initiative({ hints: ['all_epics_closed'] }),
    );

    expect(row.dueAfterInitiative).toBe(false);
    expect(row.hints).toEqual([]);
    expect(row.priority).toBeNull();
    expect(row.due).toBeNull();
  });

  it('links the next ticket', () => {
    const row = ObjectiveRows.of(
      SampleObjectives.epic({
        nextTicket: {
          id: 'I_3',
          title: 'Store credentials',
          url: 'https://github.com/acme-labs/api/issues/13',
          priority: 'P2',
        },
      }),
    );

    expect(row.next).toEqual({
      title: 'Store credentials',
      href: 'https://github.com/acme-labs/api/issues/13',
    });
  });
});

describe('ObjectiveRows tasks', () => {
  const epic = SampleObjectives.epicWithTasks();

  it('shows each task with the tracker’s own status name, assignees and link', () => {
    expect(ObjectiveRows.of(epic).tasks.items).toEqual([
      {
        id: 'I_1',
        title: 'Rate-limit sign-in attempts',
        href: 'https://github.com/acme-labs/api/issues/11',
        done: false,
        stage: 'review',
        stateLabel: 'In Review',
        assignee: 'grace, ada',
      },
      {
        id: 'I_2',
        title: 'Hash recovery codes',
        href: 'https://github.com/acme-labs/api/issues/12',
        done: true,
        stage: 'wont_do',
        stateLabel: 'Won’t Do',
        assignee: null,
      },
    ]);
  });

  it('counts the tasks left on GitHub when the list is capped', () => {
    expect(ObjectiveRows.of(epic).tasks.hiddenCount).toBe(2);
  });

  it('gives an initiative no tasks', () => {
    expect(ObjectiveRows.of(SampleObjectives.initiative()).tasks).toEqual({
      items: [],
      hiddenCount: 0,
    });
  });
});

describe('ObjectiveRows.progress', () => {
  it('reads a hand-set percent as Dash’s', () => {
    expect(ObjectiveRows.progress({ source: 'manual', percent: 40 })).toEqual({
      label: '40%',
      counts: [],
      percent: 40,
      segments: [{ stage: 'done', percent: 40 }],
      fromDash: true,
    });
  });

  it('has nothing to show without linked work or a percent', () => {
    expect(ObjectiveRows.progress({ source: 'none' })).toBeNull();
  });

  it('has nothing to show for a tracker epic with no items', () => {
    expect(
      ObjectiveRows.progress({
        source: 'tracker',
        done: 0,
        review: 0,
        doing: 0,
        total: 0,
      }),
    ).toBeNull();
  });
});

describe('ObjectiveRows.progress counts', () => {
  it('counts done, review and open, and segments the bar by stage', () => {
    expect(
      ObjectiveRows.progress({
        source: 'tracker',
        done: 66,
        review: 12,
        doing: 0,
        total: 79,
      }),
    ).toEqual({
      label: '66 done, 12 in review, 1 open',
      counts: [
        { kind: 'done', count: 66, text: '66' },
        { kind: 'review', count: 12, text: '12' },
        { kind: 'open', count: 1, text: '1' },
      ],
      percent: 84,
      segments: [
        { stage: 'done', percent: (66 / 79) * 100 },
        { stage: 'review', percent: (12 / 79) * 100 },
      ],
      fromDash: false,
    });
  });

  it('hides counts of zero, and counts doing and to do together as open', () => {
    const view = ObjectiveRows.progress({
      source: 'tracker',
      done: 1,
      review: 0,
      doing: 1,
      total: 4,
    });

    expect(view?.label).toBe('1 done, 3 open');
    expect(view?.counts.map(({ kind }) => kind)).toEqual(['done', 'open']);
    expect(view?.segments).toEqual([
      { stage: 'done', percent: 25 },
      { stage: 'doing', percent: 25 },
    ]);
  });

  it('writes the stage out when it is the only count', () => {
    const only = (done: number, review: number, total: number) =>
      ObjectiveRows.progress({
        source: 'tracker',
        done,
        review,
        doing: 0,
        total,
      })?.counts;

    expect(only(0, 2, 2)).toEqual([
      { kind: 'review', count: 2, text: '2 in review' },
    ]);
    expect(only(5, 0, 5)).toEqual([{ kind: 'done', count: 5, text: '5 done' }]);
    expect(only(0, 0, 3)).toEqual([{ kind: 'open', count: 3, text: '3 open' }]);
  });
});

describe('ObjectiveRows.update', () => {
  it('says who did what to which ticket, and when', () => {
    expect(
      ObjectiveRows.update({
        kind: 'pull_request_merged',
        occurredAt: new Date('2026-11-27T10:00:00Z'),
        actor: 'grace',
        url: 'https://github.com/acme-labs/api/pull/50',
        ticket: { id: 'I_2', title: 'Hash recovery codes' },
      }),
    ).toEqual({
      text: 'grace merged a pull request for “Hash recovery codes” · 2 hours ago',
      href: 'https://github.com/acme-labs/api/pull/50',
    });
  });

  it('falls back to “Someone” without an actor', () => {
    const update = ObjectiveRows.update({
      kind: 'commented',
      occurredAt: new Date('2026-11-27T11:59:30Z'),
      actor: null,
      url: 'https://github.com/acme-labs/api/issues/2#c1',
      ticket: { id: 'I_2', title: 'Hash recovery codes' },
    });

    expect(update?.text).toBe(
      'Someone commented on “Hash recovery codes” · just now',
    );
  });
});

describe('ObjectiveRows ring', () => {
  const allDone = (count: number) =>
    ({
      source: 'tracker',
      done: count,
      review: 0,
      doing: 0,
      total: count,
    }) as const;

  it('knows an objective whose work is all done has had work, and one with none has not', () => {
    const closed = ObjectiveRows.of(
      SampleObjectives.initiative({ progress: allDone(11), epics: [] }),
    );
    const bare = ObjectiveRows.of(
      SampleObjectives.initiative({ progress: allDone(0), epics: [] }),
    );

    expect(closed.hasTrackedWork).toBe(true);
    expect(closed.ring.state).toBe('complete');
    expect(bare.hasTrackedWork).toBe(false);
    expect(bare.ring.state).toBe('empty');
  });

  it('counts an initiative’s epics and an epic’s tickets', () => {
    const progress = allDone(4);

    expect(
      ObjectiveRows.of(SampleObjectives.initiative({ progress })).ring.headline,
    ).toBe('All epics closed');
    expect(
      ObjectiveRows.of(SampleObjectives.epic({ progress })).ring.headline,
    ).toBe('All tickets closed');
  });
});
