import type { ArtifactWidth } from '#src/artifacts/contracts/artifact-records.ts';

/** The viewport a variant is checked at for each width it may declare. */
export const artifactRenderViewports = {
  compact: { width: 420, height: 844 },
  wide: { width: 1280, height: 900 },
} as const satisfies Record<ArtifactWidth, { width: number; height: number }>;
