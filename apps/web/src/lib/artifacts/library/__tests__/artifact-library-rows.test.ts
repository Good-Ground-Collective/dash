import { describe, expect, it } from 'vitest';
import type { ArtifactLibraryItem } from '#lib/api/artifacts/artifact-library-contracts.ts';
import { ArtifactLibraryRows } from '#lib/artifacts/library/artifact-library-rows.ts';

const now = new Date('2026-12-04T12:00:00.000Z');

class Items {
  static of(overrides: Partial<ArtifactLibraryItem> = {}): ArtifactLibraryItem {
    return {
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      versionId: 'd0000000-0000-4000-8000-000000000002',
      title: 'Settings page',
      kind: 'document',
      widths: ['wide'],
      version: 2,
      versions: 2,
      reportedAt: new Date('2026-12-04T09:00:00.000Z'),
      openComments: 2,
      agent: 'juniper',
      ticket: 'acme/app#11',
      thumbnails: { wide: 'https://thumbs.example.test/w.png' },
      ...overrides,
    };
  }
}

describe('ArtifactLibraryRows.of', () => {
  it('words an artifact as its page, kind, byline, version and open comments', () => {
    const [row] = ArtifactLibraryRows.of({ artifacts: [Items.of()], now });

    expect(row).toEqual({
      id: 'd0000000-0000-4000-8000-000000000001',
      href: '/artifacts/d0000000-0000-4000-8000-000000000001',
      title: 'Settings page',
      kind: 'Document',
      byline: 'juniper · acme/app#11 · 3h ago',
      meta: 'v2 · 2 open comments',
      thumbnailUrl: 'https://thumbs.example.test/w.png',
      hasOpenComments: true,
    });
  });

  it('prefers the compact thumbnail, and has none while nothing is rendered', () => {
    const [compact, none] = ArtifactLibraryRows.of({
      artifacts: [
        Items.of({
          thumbnails: {
            compact: 'https://thumbs.example.test/c.png',
            wide: 'https://thumbs.example.test/w.png',
          },
        }),
        Items.of({ thumbnails: {}, openComments: 0 }),
      ],
      now,
    });

    expect(compact?.thumbnailUrl).toBe('https://thumbs.example.test/c.png');
    expect(none).toMatchObject({
      thumbnailUrl: null,
      meta: 'v2',
      hasOpenComments: false,
    });
  });
});
