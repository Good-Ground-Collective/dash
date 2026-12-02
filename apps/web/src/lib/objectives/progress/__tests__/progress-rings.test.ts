import { describe, expect, it } from 'vitest';
import type { ObjectiveProgress } from '#lib/api/objectives-contracts.ts';
import { ObjectiveRows } from '#lib/objectives/objective-rows.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { ProgressRings } from '#lib/objectives/progress/progress-rings.ts';

class Tracked {
  static progress(
    done: number,
    review: number,
    total: number,
  ): ObjectiveProgress {
    return { source: 'tracker', done, review, doing: 0, total };
  }
}

describe('ProgressRings.of with counted work', () => {
  it('draws done then review as arcs and leaves the rest of the track for open', () => {
    const ring = ProgressRings.of({
      progress: Tracked.progress(15, 1, 20),
      unit: 'tickets',
    });

    expect(ring.state).toBe('partial');
    expect(ring.arcs).toEqual([
      { stage: 'done', share: 0.75 },
      { stage: 'review', share: 0.05 },
    ]);
    expect(ring.headline).toBeNull();
    expect(ring.lines).toEqual([
      { kind: 'done', figure: '15', label: 'done' },
      { kind: 'review', figure: '1', label: 'in review' },
      { kind: 'open', figure: '4', label: 'open' },
    ]);
    expect(ring.label).toBe('15 done, 1 in review, 4 open');
  });

  it('leaves out the stages that have nothing in them', () => {
    const ring = ProgressRings.of({
      progress: Tracked.progress(15, 0, 20),
      unit: 'tickets',
    });

    expect(ring.arcs).toEqual([{ stage: 'done', share: 0.75 }]);
    expect(ring.label).toBe('15 done, 5 open');
  });

  it('counts doing and to do together as open', () => {
    const ring = ProgressRings.of({
      progress: { source: 'tracker', done: 1, review: 0, doing: 1, total: 4 },
      unit: 'tickets',
    });

    expect(ring.label).toBe('1 done, 3 open');
  });
});

describe('ProgressRings.of when nothing is left open', () => {
  it.each([
    ['tickets', 'All tickets closed'],
    ['epics', 'All epics closed'],
  ] as const)(
    'is complete when nothing is left, and says so for %s',
    (unit, headline) => {
      const ring = ProgressRings.of({
        progress: Tracked.progress(29, 0, 29),
        unit,
      });

      expect(ring.state).toBe('complete');
      expect(ring.headline).toBe(headline);
      expect(ring.lines).toEqual([
        { kind: 'done', figure: '29', label: 'done' },
      ]);
      expect(ring.label).toBe(`${headline}, 29 done`);
    },
  );

  it('is not complete while anything is in review', () => {
    const ring = ProgressRings.of({
      progress: Tracked.progress(3, 2, 5),
      unit: 'tickets',
    });

    expect(ring.state).toBe('partial');
    expect(ring.headline).toBeNull();
  });
});

describe('ProgressRings.of without items', () => {
  it.each([
    ['linked work with no items', Tracked.progress(0, 0, 0)],
    ['no progress at all', { source: 'none' } as const],
    ['a hand-set zero', { source: 'manual', percent: 0 } as const],
  ])('is an empty track for %s', (_name, progress) => {
    expect(ProgressRings.of({ progress, unit: 'epics' })).toEqual({
      state: 'empty',
      arcs: [],
      headline: 'No progress yet',
      lines: [],
      label: 'No progress yet',
    });
  });
});

describe('ProgressRings.of with a hand-set percent', () => {
  it('fills that share of the ring and says Dash set it', () => {
    const ring = ProgressRings.of({
      progress: { source: 'manual', percent: 40 },
      unit: 'tickets',
    });

    expect(ring.state).toBe('partial');
    expect(ring.arcs).toEqual([{ stage: 'done', share: 0.4 }]);
    expect(ring.label).toBe('40% done, set in Dash');
  });

  it('is complete at 100%', () => {
    const ring = ProgressRings.of({
      progress: { source: 'manual', percent: 100 },
      unit: 'tickets',
    });

    expect(ring.state).toBe('complete');
    expect(ring.headline).toBe('All tickets closed');
  });
});

describe('ProgressRings on an objective row, tracked work', () => {
  it('knows an objective whose work is all done has had work, and one with none has not', () => {
    const closed = ObjectiveRows.of(
      SampleObjectives.initiative({
        progress: {
          source: 'tracker',
          done: 11,
          review: 0,
          doing: 0,
          total: 11,
        },
        epics: [],
      }),
    );
    const bare = ObjectiveRows.of(
      SampleObjectives.initiative({
        progress: { source: 'tracker', done: 0, review: 0, doing: 0, total: 0 },
        epics: [],
      }),
    );

    expect(closed.hasTrackedWork).toBe(true);
    expect(closed.ring.state).toBe('complete');
    expect(bare.hasTrackedWork).toBe(false);
    expect(bare.ring.state).toBe('empty');
  });
});

describe('ProgressRings on an objective row', () => {
  it('counts an initiative’s epics and an epic’s tickets', () => {
    const closed = {
      source: 'tracker',
      done: 4,
      review: 0,
      doing: 0,
      total: 4,
    } as const;

    expect(
      ObjectiveRows.of(SampleObjectives.initiative({ progress: closed })).ring
        .headline,
    ).toBe('All epics closed');
    expect(
      ObjectiveRows.of(SampleObjectives.epic({ progress: closed })).ring
        .headline,
    ).toBe('All tickets closed');
  });
});
