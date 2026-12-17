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
