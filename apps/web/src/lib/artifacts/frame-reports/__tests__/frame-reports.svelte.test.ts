import { describe, expect, it } from 'vitest';
import { FrameReportsSvelte } from '#lib/artifacts/frame-reports/frame-reports.svelte.ts';

describe('FrameReportsSvelte', () => {
  it('has nothing detached before any frame reports', () => {
    expect([...new FrameReportsSvelte().detached]).toEqual([]);
  });

  it('unions what every frame says it could not place', () => {
    const reports = new FrameReportsSvelte();

    reports.report({
      variantKey: 'a',
      report: { attached: [1], detached: [2] },
    });
    reports.report({
      variantKey: 'b',
      report: { attached: [], detached: [2, 3] },
    });

    expect(
      [...reports.detached].toSorted((left, right) => left - right),
    ).toEqual([2, 3]);
  });

  it('replaces a frame’s earlier report with its next', () => {
    const reports = new FrameReportsSvelte();
    reports.report({
      variantKey: 'a',
      report: { attached: [], detached: [2] },
    });

    reports.report({
      variantKey: 'a',
      report: { attached: [2], detached: [] },
    });

    expect([...reports.detached]).toEqual([]);
  });

  it('forgets a frame, and ignores one it never heard from', () => {
    const reports = new FrameReportsSvelte();
    reports.report({
      variantKey: 'a',
      report: { attached: [], detached: [2] },
    });
    reports.report({
      variantKey: 'b',
      report: { attached: [], detached: [5] },
    });

    reports.forget('a');
    reports.forget('missing');

    expect([...reports.detached]).toEqual([5]);
  });
});
