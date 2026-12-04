import { describe, expect, it } from 'vitest';

import { majorBreakCutoffDays } from '#src/github-feed/definitions/major-break-idle/major-break-idle.ts';
import type {
  MajorBreakReason,
  StoredMajorBreakDecision,
} from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { MajorBreakCandidates } from '#src/needs-you-diagnostics/services/major-break-candidates/major-break-candidates.ts';

const stored: StoredMajorBreakDecision = {
  connectionId: '10000000-0000-4000-8000-000000000001',
  repository: 'acme-widgets/storefront',
  workflow: 'ci',
  branch: 'main',
  runNumber: 41,
  runUrl: 'https://github.com/acme-widgets/storefront/actions/runs/41',
  ranAt: new Date('2026-12-04T08:00:00.000Z'),
  outcome: 'not_raised',
  reason: 'no_rule',
  rule: null,
  firstDecidedAt: new Date('2026-12-04T09:00:00.000Z'),
  decidedAt: new Date('2026-12-04T11:00:00.000Z'),
};

class Candidates {
  static of(overrides: Partial<StoredMajorBreakDecision>) {
    const [candidate] = MajorBreakCandidates.of([{ ...stored, ...overrides }]);
    if (candidate === undefined) throw new TypeError('No candidate');
    return candidate;
  }
}

const reasonCases = [
  [
    'raised',
    'repository_watch',
    'Raised: the repository is set to watch this workflow',
  ],
  [
    'not_raised',
    'no_rule',
    'Not raised: no watched-check rule matches this workflow',
  ],
  [
    'not_raised',
    'repository_ignored',
    'Not raised: the repository is set to ignore this workflow',
  ],
  [
    'not_raised',
    'too_old',
    `Not raised: the failing run is older than ${String(majorBreakCutoffDays)} days`,
  ],
  [
    'not_raised',
    'already_open',
    'Not raised: this workflow’s break is already open from an earlier run',
  ],
  [
    'not_raised',
    'in_progress',
    'Not raised: no passing or failing result on the newest commit yet (still running, skipped or cancelled); nothing new raised',
  ],
] as const satisfies readonly (readonly [
  'raised' | 'not_raised',
  MajorBreakReason,
  string,
])[];

describe('MajorBreakCandidates', () => {
  it('words the too old cutoff from the days a failing run can open a break, which is 8', () => {
    expect(majorBreakCutoffDays).toBe(8);
    expect(Candidates.of({ reason: 'too_old' }).reason.text).toContain(
      '8 days',
    );
  });

  it('names the watched-check rule that raised a failing workflow', () => {
    expect(
      Candidates.of({
        outcome: 'raised',
        reason: 'rule',
        rule: { repository: 'acme-*', pattern: 'ci' },
      }),
    ).toMatchObject({
      source: 'major_break',
      outcome: 'raised',
      subject: 'acme-widgets/storefront · ci',
      url: stored.runUrl,
      decidedAt: '2026-12-04T09:00:00.000Z',
      reason: {
        code: 'rule',
        text: 'Raised: your watched-check rule “ci” in acme-* matches this workflow',
      },
      majorBreak: {
        repository: 'acme-widgets/storefront',
        workflow: 'ci',
        runNumber: 41,
        rule: { repository: 'acme-*', pattern: 'ci' },
      },
    });
  });

  it.each(reasonCases)(
    'says in words why a decision of %s %s was reached',
    (outcome, reason, text) => {
      expect(Candidates.of({ outcome, reason })).toMatchObject({
        outcome,
        reason: { code: reason, text },
        majorBreak: { rule: null },
      });
    },
  );
});
