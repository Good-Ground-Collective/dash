import { describe, expect, it } from 'vitest';
import { StudioViewModel } from '#lib/artifacts/studio/studio-view-model.ts';
import { StudioWidths } from '#lib/artifacts/studio/studio-widths.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';

const [ask] = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
}).asks;
const [sampled] = ask?.artifacts ?? [];

if (sampled === undefined) throw new Error('The sample asks about an artifact');

if (ask === undefined) throw new Error('The sample has an ask');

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

describe('StudioWidths as StudioViewModel applies them across versions', () => {
  it('follows the shown version: Wide for a one-variant v1, Compact for a two-variant latest', () => {
    const [first] = base.variants;
    if (first === undefined) throw new Error('The sample has variants');
    const grown: NeedsYouAskArtifact = {
      ...base,
      widths: ['compact', 'wide'],
      version: 2,
      history: [
        {
          version: 1,
          versionId: 'e0000000-0000-4000-8000-000000000001',
          variants: [{ key: first.key, label: first.label }],
        },
        { version: 2, versionId: 'e0000000-0000-4000-8000-000000000002' },
      ],
    };
    const at = (viewing: number | null) =>
      StudioViewModel.of({
        ask,
        artifact: grown,
        view: StudioViewModel.COMPARE,
        width: null,
        viewing,
      }).width;

    expect(at(1)).toBe('wide');
    expect(at(null)).toBe('compact');
  });
});

describe('StudioWidths for a document', () => {
  const reading: NeedsYouAskArtifact = {
    ...base,
    kind: 'document',
    widths: ['wide'],
  };

  it('offers no width to choose, whatever the artifact declares', () => {
    expect(StudioWidths.reads(reading)).toBe(true);
    expect(StudioWidths.reads(base)).toBe(false);
    expect(StudioWidths.options(reading)).toEqual([]);
  });

  it('fills the stage in Studio: Wide with no pixel width, even when Compact is asked', () => {
    const model = StudioViewModel.of({
      ask,
      artifact: reading,
      view: StudioViewModel.COMPARE,
      width: 'compact',
      viewing: null,
    });

    expect(model.widths).toEqual([]);
    expect(model.width).toBe('wide');
    expect(model.frames.every(({ pixels }) => pixels === null)).toBe(true);
  });
});
