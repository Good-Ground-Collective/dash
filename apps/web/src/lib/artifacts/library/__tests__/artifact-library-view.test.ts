import { describe, expect, it } from 'vitest';
import type { ArtifactLibraryDetail } from '#lib/api/artifacts/artifact-library-contracts.ts';
import { ArtifactLibraryView } from '#lib/artifacts/library/artifact-library-view.ts';
import { StudioViewModel } from '#lib/artifacts/studio/studio-view-model.ts';

const first = 'd0000000-0000-4000-8000-000000000011';
const second = 'd0000000-0000-4000-8000-000000000012';

class Details {
  static of(): ArtifactLibraryDetail {
    const version = (n: number, versionId: string, keys: string[]) => ({
      versionId,
      version: n,
      title: `Settings v${String(n)}`,
      kind: 'html' as const,
      widths: ['compact' as const, 'wide' as const],
      links: n === 2 ? { ticket: 'acme/app#11' } : null,
      reportedAt: new Date('2026-12-04T09:00:00.000Z'),
      variants: keys.map((key) => ({
        key,
        label: `Option ${key}`,
        thumbnails: {},
      })),
    });
    return {
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      title: 'Settings v2',
      kind: 'html',
      openComments: 1,
      openQuestionId: null,
      versions: [version(1, first, ['a']), version(2, second, ['a', 'b'])],
    };
  }
}

describe('ArtifactLibraryView.asked', () => {
  it('shows the newest accepted version with every accepted version in its history', () => {
    const artifact = ArtifactLibraryView.asked(Details.of());

    expect(artifact).toMatchObject({
      versionId: second,
      title: 'Settings v2',
      version: 2,
      versions: 2,
      openComments: 1,
      history: [
        { version: 1, versionId: first, variants: [{ key: 'a' }] },
        {
          version: 2,
          versionId: second,
          variants: [{ key: 'a' }, { key: 'b' }],
        },
      ],
    });
    expect(artifact?.variants.map(({ key }) => key)).toEqual(['a', 'b']);
  });

  it('has nothing to show for an artifact with no accepted version', () => {
    expect(
      ArtifactLibraryView.asked({ ...Details.of(), versions: [] }),
    ).toBeNull();
  });

  it('lets the stage open an earlier version with the variants it offered, with no question around it', () => {
    const artifact = ArtifactLibraryView.asked(Details.of());
    expect(artifact).not.toBeNull();
    if (artifact === null) return;

    const model = StudioViewModel.of({
      ask: { questions: [] },
      artifact,
      view: StudioViewModel.COMPARE,
      width: null,
      viewing: 1,
    });

    expect(
      model.frames.map(({ versionId, choosable }) => [versionId, choosable]),
    ).toEqual([[first, false]]);
    expect(model.versions.map(({ version }) => version)).toEqual([2, 1]);
    expect(model.viewingNote).toBe('Viewing v1 of 2');
  });
});

describe('ArtifactLibraryView with versions of different kinds and widths', () => {
  const shown = (props: {
    older: Partial<ArtifactLibraryDetail['versions'][number]>;
    newer: Partial<ArtifactLibraryDetail['versions'][number]>;
    width?: 'compact' | 'wide';
  }) => {
    const detail = Details.of();
    const [one, two] = detail.versions;
    if (one === undefined || two === undefined) throw new Error('no versions');
    detail.versions = [
      { ...one, ...props.older },
      { ...two, ...props.newer },
    ];
    const artifact = ArtifactLibraryView.asked(detail);
    if (artifact === null) throw new Error('no artifact');
    const model = StudioViewModel.of({
      ask: { questions: [] },
      artifact,
      view: StudioViewModel.COMPARE,
      width: props.width ?? null,
      viewing: 1,
    });
    return { detail, model };
  };

  it('reads an older document behind a newer html version in the reading frame, with no width switch', () => {
    const { detail, model } = shown({
      older: { kind: 'document', widths: [] },
      newer: { kind: 'html' },
    });

    expect(model.widths).toEqual([]);
    expect(model.frames.map(({ pixels }) => pixels)).toEqual([null]);
    expect(ArtifactLibraryView.kindOf({ detail, viewing: 1 })).toBe('document');
    expect(ArtifactLibraryView.kindOf({ detail, viewing: null })).toBe('html');
  });

  it('frames an older html version behind a newer document with its own widths and a width switch', () => {
    const { detail, model } = shown({
      older: { kind: 'html', widths: ['compact', 'wide'] },
      newer: { kind: 'document', widths: [] },
      width: 'compact',
    });

    expect(model.widths.map(({ width, enabled }) => [width, enabled])).toEqual([
      ['compact', true],
      ['wide', true],
    ]);
    expect(model.width).toBe('compact');
    expect(model.frames.map(({ pixels }) => pixels)).toEqual([420]);
    expect(ArtifactLibraryView.kindOf({ detail, viewing: 1 })).toBe('html');
  });

  it('opens a wide-only older version behind a compact-only newer one at wide', () => {
    const { model } = shown({
      older: { widths: ['wide'] },
      newer: { widths: ['compact'] },
    });

    expect(model.width).toBe('wide');
    expect(model.widths.map(({ enabled }) => enabled)).toEqual([false, true]);
    expect(model.frames.map(({ pixels }) => pixels)).toEqual([null]);
  });
});

describe('ArtifactLibraryView.ticketOf', () => {
  it('names the ticket of the newest accepted version, and none when it names none', () => {
    expect(ArtifactLibraryView.ticketOf(Details.of())).toBe('acme/app#11');

    const unlinked = Details.of();
    unlinked.versions = unlinked.versions.map((version) => ({
      ...version,
      links: null,
    }));
    expect(ArtifactLibraryView.ticketOf(unlinked)).toBeUndefined();
  });
});
