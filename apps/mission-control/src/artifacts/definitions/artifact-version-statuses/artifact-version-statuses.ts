/** Where a version stands: waiting to be checked, accepted for display, or rejected with the problems found. */
export const artifactVersionStatuses = [
  'pending',
  'accepted',
  'rejected',
] as const;

export type ArtifactVersionStatus = (typeof artifactVersionStatuses)[number];
