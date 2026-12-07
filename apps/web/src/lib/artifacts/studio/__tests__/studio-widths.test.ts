import { describe, expect, it } from 'vitest';
import { StudioWidths } from '#lib/artifacts/studio/studio-widths.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';

const [ask] = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
}).asks;
const [sampled] = ask?.artifacts ?? [];

if (sampled === undefined) throw new Error('The sample asks about an artifact');

const base: NeedsYouAskArtifact = sampled;

class Artifacts {
  static declaring(widths: NeedsYouAskArtifact['widths']) {
    return { ...base, widths };
  }
}

describe('StudioWidths', () => {
  it('treats an artifact that declares nothing as supporting both', () => {
    const options = StudioWidths.options(Artifacts.declaring([]));

    expect(options.map(({ enabled }) => enabled)).toEqual([true, true]);
  });

  it('opens at Compact by default and at the widest supported width when asked', () => {
    const widths = StudioWidths.options(
      Artifacts.declaring(['compact', 'wide']),
    );

    expect(StudioWidths.of({ widths, asked: null, widest: false })).toBe(
      'compact',
    );
    expect(StudioWidths.of({ widths, asked: null, widest: true })).toBe('wide');
  });

  it('falls back to what the artifact supports', () => {
    const compactOnly = StudioWidths.options(Artifacts.declaring(['compact']));
    const wideOnly = StudioWidths.options(Artifacts.declaring(['wide']));

    expect(
      StudioWidths.of({ widths: compactOnly, asked: null, widest: true }),
    ).toBe('compact');
    expect(
      StudioWidths.of({ widths: wideOnly, asked: 'compact', widest: false }),
    ).toBe('wide');
  });

  it('honours a supported width that was asked for', () => {
    const widths = StudioWidths.options(
      Artifacts.declaring(['compact', 'wide']),
    );

    expect(StudioWidths.of({ widths, asked: 'compact', widest: true })).toBe(
      'compact',
    );
  });
});
