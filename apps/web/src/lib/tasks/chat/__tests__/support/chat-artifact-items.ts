import type { ArtifactLibraryItem } from '#lib/api/artifacts/artifact-library-contracts.ts';

/** Artifacts as Mission Control lists them, numbered. */
export class ChatArtifactItems {
  static of(props: { n: number; reportedAt: string }): ArtifactLibraryItem {
    const tail = String(props.n).padStart(12, '0');
    return {
      artifactId: `d0000000-0000-4000-8000-${tail}`,
      versionId: `e0000000-0000-4000-8000-${tail}`,
      title: `Artifact ${String(props.n)}`,
      kind: 'html',
      widths: ['compact'],
      version: 2,
      versions: 2,
      reportedAt: new Date(props.reportedAt),
      openComments: 0,
      agent: 'juniper',
      thumbnails: { compact: 'https://thumbs.test/a.png' },
    };
  }
}
