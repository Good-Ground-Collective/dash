import { describe, expect, it } from 'vitest';

import { majorBreakCandidateSchema } from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';

class Candidates {
  static withUrl(url: string | null) {
    return {
      source: 'major_break',
      id: 'connection-1:acme/widgets:ci:9:rule',
      subject: 'acme/widgets · ci',
      url,
      decidedAt: '2026-12-04T09:00:00.000Z',
      outcome: 'not_raised',
      reason: { code: 'already_open', text: 'Not raised: already open' },
      majorBreak: {
        repository: 'acme/widgets',
        workflow: 'ci',
        runNumber: 9,
        rule: null,
      },
    };
  }
}

describe('majorBreakCandidateSchema links', () => {
  it.each([
    'https://github.com/acme/widgets/actions/runs/9',
    'http://ci.example.test/runs/9',
    null,
  ])('accepts %s', (url) => {
    expect(
      majorBreakCandidateSchema.safeParse(Candidates.withUrl(url)).success,
    ).toBe(true);
  });

  it.each(['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.test/a'])(
    'refuses %s, which the page would otherwise open',
    (url) => {
      expect(
        majorBreakCandidateSchema.safeParse(Candidates.withUrl(url)).success,
      ).toBe(false);
    },
  );
});
