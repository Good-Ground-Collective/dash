/** Where a render stands: waiting for a renderer, finished, or failed. */
export const artifactRenderStatuses = ['pending', 'ok', 'failed'] as const;

export type ArtifactRenderStatus = (typeof artifactRenderStatuses)[number];
