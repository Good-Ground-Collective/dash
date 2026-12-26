import { briefingRunSchema } from '#lib/api/briefings/briefing-contracts.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LegacyBriefings,
  SampleBriefings,
} from '#lib/briefing/__tests__/support/sample-briefings.ts';
import {
  type BriefingState,
  BriefingView,
} from '#lib/briefing/briefing-view.ts';

const now = new Date('2026-11-27T12:00:00Z');

class Sample {
  static view(state: BriefingState): BriefingView {
    return new BriefingView({ state, now });
  }

  static loaded(overrides: Parameters<typeof SampleBriefings.briefings>[0]) {
    return Sample.view({
      status: 'loaded',
      briefings: SampleBriefings.briefings(overrides),
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BriefingView, a good briefing', () => {
  const view = Sample.loaded({});

  it('splits the briefing into an opening, actions and a closing', () => {
    expect(view.status).toBe('ready');
    expect(view.sections?.opening).toHaveLength(2);
    expect(view.sections?.actions).toHaveLength(1);
    expect(view.sections?.closing).toHaveLength(1);
    expect(view.paragraphs).toEqual([]);
  });

  it('keeps the segments of an action with their links', () => {
    expect(view.sections?.actions[0]?.map(({ href }) => href)).toEqual([
      null,
      'https://github.com/acme/api/pull/9',
      null,
    ]);
  });

  it('says when it was generated', () => {
    expect(view.generated).toBe('Generated 20 minutes ago');
  });

  it('moves the generated age on when only the clock advances', () => {
    const later = new BriefingView({
      state: {
        status: 'loaded',
        briefings: SampleBriefings.briefings({}),
      },
      now: new Date(now.getTime() + 60 * 60_000),
    });

    expect(later.generated).toBe('Generated 1 hour ago');
  });

  it('lists the sources that held something', () => {
    expect(view.sources).toEqual([
      '4 objectives',
      '1 review request',
      '2 failed runs',
      '3 agents',
      '1 bench',
    ]);
  });

  it('allows Regenerate with no note', () => {
    expect(view.canRegenerate).toBe(true);
    expect(view.note).toBeNull();
    expect(view.budgetNote).toBeNull();
  });
});

describe('BriefingView, a briefing with no closing', () => {
  it('keeps an empty closing so the card draws no paragraph for it', () => {
    const view = Sample.loaded({
      latest: SampleBriefings.run({
        sections: {
          opening: [{ text: 'Work continues.', href: null }],
          actions: [],
          closing: [],
        },
      }),
    });

    expect(view.sections?.closing).toEqual([]);
    expect(view.sections?.opening).toHaveLength(1);
  });
});

describe('BriefingView, model text that looks like a link', () => {
  it('keeps a bare URL or markdown link as literal text with no href', () => {
    const text =
      'See https://evil.example/login or [the card](https://evil.example/x).';
    const view = Sample.loaded({
      latest: SampleBriefings.run({
        sections: {
          opening: [{ text, href: null }],
          actions: [],
          closing: [{ text: 'Done.', href: null }],
        },
      }),
    });

    expect(view.sections?.opening).toEqual([{ text, href: null }]);
  });
});

describe('BriefingView, a run that did not produce a briefing', () => {
  const latest = SampleBriefings.run();

  it('keeps the last good briefing and says the newer run failed', () => {
    const failed = SampleBriefings.run({
      id: '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0002',
      status: 'failed',
      finishedAt: new Date('2026-11-27T11:50:00Z'),
      sections: null,
      paragraphs: null,
      error: 'The writer timed out.',
      failureReason: 'provider',
    });
    const view = Sample.loaded({ latest, lastRun: failed });

    expect(view.sections?.actions).toHaveLength(1);
    expect(view.note).toBe(
      'The latest run failed 10 minutes ago, so this is the previous briefing. The model provider couldn’t be reached.',
    );
  });

  it('says a newer run was skipped over budget, and turns Regenerate off', () => {
    const skipped = SampleBriefings.run({
      status: 'skipped_over_budget',
      finishedAt: new Date('2026-11-27T11:50:00Z'),
      sections: null,
      paragraphs: null,
    });
    const view = Sample.loaded({
      latest,
      lastRun: skipped,
      budget: {
        month: '2026-11',
        spentUsd: 100,
        capUsd: 100,
        runs: 37,
        reached: true,
      },
    });

    expect(view.note).toContain('skipped 10 minutes ago');
    expect(view.canRegenerate).toBe(false);
    expect(view.budgetNote).toBe(
      'This month’s budget is reached, so Regenerate is off.',
    );
  });

  it('shows no note when the last run is the briefing on show', () => {
    expect(Sample.loaded({ latest, lastRun: latest }).note).toBeNull();
  });
});

describe('BriefingView, how a failed run is worded', () => {
  const latest = SampleBriefings.run();

  it.each([
    ['ceiling', 'The model ran out of room before it finished.'],
    ['refused', 'The model declined to write it.'],
    ['unreadable', 'The model’s answer wasn’t usable.'],
    ['incomplete', 'The model stopped before it finished.'],
    [null, 'Something went wrong while writing it.'],
  ] as const)(
    'words a failure for %s with fixed text',
    (failureReason, sentence) => {
      const failed = SampleBriefings.run({
        status: 'failed',
        finishedAt: new Date('2026-11-27T11:50:00Z'),
        sections: null,
        paragraphs: null,
        error: 'stored operator text',
        failureReason,
      });

      const view = Sample.loaded({ latest, lastRun: failed });

      expect(view.note).toBe(
        `The latest run failed 10 minutes ago, so this is the previous briefing. ${sentence}`,
      );
    },
  );

  it('maps the over-budget wire reason before wording a failed run', () => {
    const failed = briefingRunSchema.parse({
      ...SampleBriefings.run({
        status: 'failed',
        id: '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0002',
        finishedAt: new Date('2026-11-27T11:50:00Z'),
      }),
      failureReason: 'over_budget',
    });

    expect(failed.failureReason).toBe('overBudget');
    expect(Sample.loaded({ latest, lastRun: failed }).note).toContain(
      'This month’s budget was reached.',
    );
  });

  it('never shows the stored error, even when it holds markup or a link', () => {
    const failed = SampleBriefings.run({
      status: 'failed',
      finishedAt: new Date('2026-11-27T11:50:00Z'),
      sections: null,
      paragraphs: null,
      error: '<img src=x onerror=alert(1)> see https://evil.example/login',
      failureReason: 'refused',
    });

    const view = Sample.loaded({ latest, lastRun: failed });

    expect(view.note).not.toContain('<img');
    expect(view.note).not.toContain('evil.example');
  });
});

describe('BriefingView, without a briefing', () => {
  it('offers Regenerate when configured but nothing has run', () => {
    const view = Sample.loaded({ latest: null, lastRun: null, history: [] });

    expect(view.status).toBe('empty');
    expect(view.message).toBe(
      'No briefing yet. Regenerate to write the first one.',
    );
    expect(view.canRegenerate).toBe(true);
    expect(view.generated).toBeNull();
  });

  it('says it is not set up and offers nothing when not configured', () => {
    const view = Sample.loaded({
      configured: false,
      latest: null,
      lastRun: null,
    });

    expect(view.status).toBe('unconfigured');
    expect(view.canRegenerate).toBe(false);
  });

  it('says Mission Control could not be read', () => {
    const view = Sample.view({ status: 'failed' });

    expect(view.status).toBe('failed');
    expect(view.message).toContain('isn’t available');
    expect(view.canRegenerate).toBe(false);
  });
});

describe('BriefingView, a run in progress', () => {
  it('passes on the run Mission Control reports', () => {
    const running = { runId: 'wf-1', startedAt: now };

    expect(Sample.loaded({ running }).running).toEqual(running);
  });
});

describe('BriefingView, a briefing written before sections', () => {
  const view = Sample.loaded({ latest: LegacyBriefings.run() });

  it('shows its paragraphs as they were written and has no sections', () => {
    expect(view.status).toBe('ready');
    expect(view.sections).toBeNull();
    expect(view.paragraphs).toHaveLength(1);
    expect(view.paragraphs[0]?.map(({ href }) => href)).toEqual([
      null,
      'https://github.com/acme/api/pull/9',
      null,
    ]);
  });
});

describe('BriefingView, for a person with no active workspace', () => {
  const view = Sample.view({ status: 'no-active-workspace' });

  it('says only that, and offers no regeneration', () => {
    expect(view.status).toBe('no-active-workspace');
    expect(view.message).toBe('No active workspace');
    expect(view.canRegenerate).toBe(false);
    expect(view.sections).toBeNull();
    expect(view.sources).toEqual([]);
    expect(view.generated).toBeNull();
  });
});
