import type { ArtifactKind } from '#src/artifacts/contracts/artifact-records.ts';

/** The kinds whose variants are checked and thumbnailed at each width they declare. Markdown and Mermaid are drawn by the artifact origin's frame, so they have no render here. */
export const artifactRenderedKinds = [
  'html',
  'image',
] as const satisfies readonly ArtifactKind[];

export type ArtifactRenderedKind = (typeof artifactRenderedKinds)[number];
