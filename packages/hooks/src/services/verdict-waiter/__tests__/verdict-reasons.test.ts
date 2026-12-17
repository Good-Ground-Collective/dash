import { describe, expect, it } from 'vitest';

import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { VerdictReasons } from '#src/services/verdict-waiter/verdict-reasons.js';

describe('VerdictReasons', () => {
  it('lists each problem of a rejection by code, with the width when it has one, and quotes its message', () => {
    expect(
      VerdictReasons.lines({
        status: 'rejected',
        file: '/inbox/a.status.json',
        verdict: VerdictFiles.status({
          state: 'rejected',
          url: undefined,
          problems: [
            { code: 'overflow', message: 'Too "wide".', width: 'compact' },
            { code: 'missing-viewport', message: 'No viewport tag.' },
          ],
        }).payload,
      }),
    ).toEqual([
      '- overflow at compact width: "Too \\"wide\\"."',
      '- missing-viewport: "No viewport tag."',
    ]);
  });

  it('says Dash gave no reason for a rejection that lists no problems', () => {
    expect(
      VerdictReasons.lines({
        status: 'rejected',
        file: '/inbox/a.status.json',
        verdict: VerdictFiles.status({
          state: 'rejected',
          url: undefined,
          problems: [],
        }).payload,
      }),
    ).toEqual(['- Dash gave no reason.']);
  });

  it('lists the issues of a refusal record, naming the whole artifact for an issue with no path', () => {
    expect(
      VerdictReasons.lines({
        status: 'refused',
        file: '/artifacts/.a.refused.json',
        reason: 'invalid',
        issues: [
          { path: 'variants.0', message: 'Not valid.' },
          { path: '', message: 'Too big.' },
        ],
      }),
    ).toEqual(['- variants.0: "Not valid."', '- (whole artifact): "Too big."']);
  });

  it('gives the reason of a refusal record that names no issues', () => {
    expect(
      VerdictReasons.lines({
        status: 'refused',
        file: '/artifacts/.a.refused.json',
        reason: 'too-large',
        issues: [],
      }),
    ).toEqual(['- (whole artifact): "too-large"']);
  });
});
