import { describe, expect, it } from 'vitest';
import {
  Sample,
  sha,
} from '#lib/pull-view/picks/__tests__/support/sample-picks.ts';
import { PullLinePicks } from '#lib/pull-view/picks/pull-line-picks.ts';

describe('PullLinePicks hunks', () => {
  it('words the path, the line range, the reason and each line with its sign', () => {
    const [hunk] = Sample.loaded().hunks;

    expect(hunk).toMatchObject({
      path: 'src/cart.ts',
      range: 'lines 40–52',
      reason: 'Changes how totals are rounded.',
      more: null,
      lines: [
        { kind: 'context', sign: ' ', text: 'const total = sum(items);' },
        { kind: 'removed', sign: '-', text: 'return total;' },
        { kind: 'added', sign: '+', text: 'return round(total);' },
      ],
    });
  });

  it('says one line for a single-line range and nothing for a hunk with no new lines', () => {
    const view = Sample.loaded({
      set: {
        picks: [
          Sample.pick({ newStart: 7, newEnd: 7 }),
          Sample.pick({ newStart: 0, newEnd: 0 }),
        ],
      },
    });

    expect(view.hunks.map((hunk) => hunk.range)).toEqual(['line 7', null]);
  });

  it('counts the lines the snapshot left out', () => {
    const view = Sample.loaded({
      set: {
        picks: [Sample.pick({ moreLines: 4 }), Sample.pick({ moreLines: 1 })],
      },
    });

    expect(view.hunks.map((hunk) => hunk.more)).toEqual([
      '+4 more lines',
      '+1 more line',
    ]);
  });

  it('keeps line text exactly as it came, markup included, for the panel to escape', () => {
    const view = Sample.loaded({
      set: {
        picks: [
          Sample.pick({
            lines: [{ kind: 'added', text: '<img src=x onerror=alert(1)>' }],
          }),
        ],
      },
    });

    expect(view.hunks[0]?.lines[0]?.text).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('PullLinePicks file links', () => {
  it('links the file at the commit the lines were picked at, anchored on the range', () => {
    expect(Sample.loaded().hunks[0]?.githubUrl).toBe(
      `https://github.com/acme-labs/api/blob/${sha}/src/cart.ts#L40-L52`,
    );
  });

  it('anchors a single line on that line and omits the anchor without new lines', () => {
    const view = Sample.loaded({
      set: {
        picks: [
          Sample.pick({ newStart: 7, newEnd: 7 }),
          Sample.pick({ newStart: 0, newEnd: 0 }),
        ],
      },
    });

    expect(view.hunks.map((hunk) => hunk.githubUrl?.split('#')[1])).toEqual([
      'L7',
      undefined,
    ]);
  });
});

describe('PullLinePicks links for deletions', () => {
  it('builds no link for a hunk that deletes the whole file, which is gone at the picked head', () => {
    const view = Sample.loaded({
      set: { picks: [Sample.pick({ newStart: 0, newEnd: 0 })] },
    });

    expect(view.hunks[0]?.githubUrl).toBeNull();
    expect(view.hunks[0]?.range).toBeNull();
  });

  it('still links a pure deletion inside a file that survives, and a changed range', () => {
    const view = Sample.loaded({
      set: {
        picks: [
          Sample.pick({ newStart: 4, newEnd: 4 }),
          Sample.pick({ newStart: 10, newEnd: 12 }),
        ],
      },
    });

    expect(view.hunks.map((hunk) => hunk.githubUrl)).toEqual([
      `https://github.com/acme-labs/api/blob/${sha}/src/cart.ts#L4`,
      `https://github.com/acme-labs/api/blob/${sha}/src/cart.ts#L10-L12`,
    ]);
  });
});

describe('PullLinePicks file link safety', () => {
  it('encodes every path segment', () => {
    const view = Sample.loaded({
      set: {
        picks: [Sample.pick({ path: 'docs/a b/#1?.md' })],
      },
    });

    expect(view.hunks[0]?.githubUrl).toContain(
      `/blob/${sha}/docs/a%20b/%231%3F.md#L40-L52`,
    );
  });

  it.each(['../../other/repo/x.ts', 'src/../x.ts', '/etc/passwd', 'a//b', ''])(
    'builds no link for the path %j, which could leave the repository',
    (path) => {
      const view = Sample.loaded({ set: { picks: [Sample.pick({ path })] } });

      expect(view.hunks[0]?.githubUrl).toBeNull();
    },
  );

  it.each([
    'http://github.com/acme-labs/api',
    'https://evil.example/acme-labs/api',
    'https://github.com.evil.example/acme-labs/api',
    'https://github.com/acme-labs',
    'javascript:alert(1)',
    'not a url',
  ])('builds no link from the repository address %j', (repository) => {
    expect(Sample.loaded({}, repository).hunks[0]?.githubUrl).toBeNull();
  });

  it('builds no link from a head that is not a commit', () => {
    const view = Sample.loaded({ set: { headSha: 'main/../../x' } });

    expect(view.hunks[0]?.githubUrl).toBeNull();
  });
});

describe('PullLinePicks wording', () => {
  it('shows the short commit the picks were made at, and nothing before any picks', () => {
    expect(Sample.loaded().pickedAt).toBe('Picked at a1b2c3d');
    expect(Sample.loaded({ picks: null }).pickedAt).toBeNull();
  });

  it('adds the new-commits note only when the report says the pull request moved on', () => {
    expect(Sample.loaded().notes).toEqual([]);
    expect(Sample.loaded({ set: { outdated: true } }).notes).toEqual([
      { text: 'The PR has new commits since', warns: true },
    ]);
  });

  it('tells a new set from the one held by when it was picked', () => {
    expect(Sample.loaded().pickedAtTime).toBe(
      new Date('2026-12-04T10:00:00Z').getTime(),
    );
    expect(Sample.loaded({ picks: null }).pickedAtTime).toBeNull();
  });

  it('adds the part-of-the-diff note when truncated', () => {
    const view = Sample.loaded({ set: { truncated: true, outdated: true } });

    expect(view.notes).toEqual([
      { text: 'The PR has new commits since', warns: true },
      { text: 'Picked from part of the diff', warns: false },
    ]);
  });

  it('gives empty, failed and not-yet-picked sets their own line', () => {
    expect(
      Sample.loaded({ set: { status: 'empty', picks: [] } }).emptyLine,
    ).toBe('No hunks to pick from.');
    expect(
      Sample.loaded({ set: { status: 'failed', picks: [] } }).emptyLine,
    ).toBe('Couldn’t pick lines.');
    expect(
      Sample.loaded({ set: { status: 'picked', picks: [] } }).emptyLine,
    ).toBe('No hunks to pick from.');
    expect(Sample.loaded({ picks: null }).emptyLine).toBe('No picks yet.');
    expect(Sample.loaded().emptyLine).toBeNull();
  });

  it('shows the quiet notice of a failed read, without hunks', () => {
    const view = Sample.view({ status: 'failed', message: 'Not loaded.' });

    expect(view.notice).toBe('Not loaded.');
    expect(view.hunks).toEqual([]);
    expect(view.emptyLine).toBeNull();
    expect(view.offersReEvaluate).toBe(false);
  });
});

describe('PullLinePicks at the budget cap and without a key', () => {
  const paused = {
    budget: { reached: true, resetsAt: new Date('2027-01-01T05:00:00Z') },
    stoppedBecause: 'monthly_budget_used',
  } as const;

  it('says picks are paused with the reset day and month in the person’s zone, and turns Re-evaluate off', () => {
    const view = Sample.loaded(paused);

    expect(view.stoppedNote).toBe('Picks paused: budget, resets 1 January');
    expect(view.offersReEvaluate).toBe(true);
    expect(view.canReEvaluate).toBe(false);
  });

  it('words the reset day in the zone of the person, not the machine', () => {
    const view = new PullLinePicks({
      state: {
        status: 'loaded',
        report: Sample.report({
          ...paused,
          budget: {
            reached: true,
            resetsAt: new Date('2027-01-01T02:00:00Z'),
          },
        }),
      },
      timeZone: 'America/Los_Angeles',
      repositoryUrl: 'https://github.com/acme-labs/api',
    });

    expect(view.stoppedNote).toBe('Picks paused: budget, resets 31 December');
  });

  it('reads an unknown zone as UTC', () => {
    const view = new PullLinePicks({
      state: { status: 'loaded', report: Sample.report(paused) },
      timeZone: 'Not/AZone',
      repositoryUrl: 'https://github.com/acme-labs/api',
    });

    expect(view.stoppedNote).toBe('Picks paused: budget, resets 1 January');
  });
});

describe('PullLinePicks without an OpenAI key', () => {
  it('says picks are off and hides Re-evaluate without an OpenAI key', () => {
    const view = Sample.loaded({
      configured: false,
      stoppedBecause: 'not_configured',
      picks: null,
    });

    expect(view.stoppedNote).toBe(
      'Picks are off. Ask whoever runs Dash to set them up.',
    );
    expect(view.offersReEvaluate).toBe(false);
    expect(view.canReEvaluate).toBe(false);
    expect(view.emptyLine).toBeNull();
  });

  it('allows Re-evaluate while picking runs', () => {
    const view = Sample.loaded();

    expect(view.stoppedNote).toBeNull();
    expect(view.canReEvaluate).toBe(true);
  });
});

describe('PullLinePicks refusals', () => {
  const view = Sample.loaded();

  const refused = Sample.refusal;

  it('says how long to wait after a rate-limited click, in plain words', () => {
    const line = (seconds: number | null) =>
      view.refusal(
        refused({
          status: 429,
          code: 'REVIEW_PICKS_RATE_LIMITED',
          retryAfterSeconds: seconds,
        }),
      );

    expect(line(30)).toBe(
      'You’ve re-evaluated this a lot lately. Try again in 30 seconds.',
    );
    expect(line(1)).toContain('in 1 second.');
    expect(line(61)).toContain('in 2 minutes.');
    expect(line(600)).toContain('in 10 minutes.');
    expect(line(3601)).toContain('in 2 hours.');
    expect(line(null)).toContain('in a few minutes.');
  });

  it('shows the paused message with the reset date for a spent budget', () => {
    expect(
      view.refusal(
        refused({
          status: 409,
          code: 'REVIEW_PICKS_BUDGET_USED',
          resetsAt: new Date('2027-01-01T05:00:00Z'),
        }),
      ),
    ).toBe('Picks paused: budget, resets 1 January');
  });
});

describe('PullLinePicks other refusals', () => {
  const view = Sample.loaded();
  const refused = Sample.refusal;

  it('says picks are off for 503, and asks for a sign-in for 401', () => {
    expect(
      view.refusal(
        refused({ status: 503, code: 'REVIEW_PICKS_NOT_CONFIGURED' }),
      ),
    ).toContain('Picks are off');
    expect(
      view.refusal(refused({ status: 401, code: 'SIGN_IN_REQUIRED' })),
    ).toBe('Your Dash session ended. Sign in to continue.');
  });

  it('says the pull request is gone for 404, and falls back for anything else', () => {
    expect(
      view.refusal(refused({ status: 404, code: 'PULL_REQUEST_NOT_FOUND' })),
    ).toContain('can’t find this pull request');
    expect(view.refusal(null)).toBe(
      'Mission Control didn’t start a new pick. Try again.',
    );
    expect(view.refusal(refused({ status: 502, code: 'UNKNOWN' }))).toBe(
      'Mission Control didn’t start a new pick. Try again.',
    );
  });
});
