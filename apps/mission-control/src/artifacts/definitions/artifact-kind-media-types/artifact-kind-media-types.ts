import type {
  ArtifactKind,
  ArtifactMediaType,
} from '#src/artifacts/contracts/artifact-records.ts';

/** The media types a variant of each kind of artifact may have. */
export const artifactKindMediaTypes = {
  html: ['text/html'],
  image: ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'],
  markdown: ['text/markdown'],
  document: ['text/markdown'],
  mermaid: ['text/vnd.mermaid'],
} as const satisfies Record<ArtifactKind, readonly ArtifactMediaType[]>;

/** The media types whose content Dash reads to check it, because a browser may run it. */
export const scannedArtifactMediaTypes = [
  'text/html',
  'image/svg+xml',
] as const satisfies readonly ArtifactMediaType[];
