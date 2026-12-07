import type { ArtifactKind } from '#src/artifacts/contracts/artifact-records.ts';

/** The kinds whose variants are checked and thumbnailed at each width they declare. HTML is drawn by the renderer as the agent wrote it, Markdown, documents and Mermaid as the artifact origin's frame would draw them, and images are scaled here without a browser. */
export const artifactRenderedKinds = [
  'html',
  'image',
  'markdown',
  'document',
  'mermaid',
] as const satisfies readonly ArtifactKind[];

export type ArtifactRenderedKind = (typeof artifactRenderedKinds)[number];
