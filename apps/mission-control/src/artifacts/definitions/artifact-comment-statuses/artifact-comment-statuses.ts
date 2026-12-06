/** Where a comment stands: waiting on the agent, answered by a newer version, or closed by the person who made it. */
export const artifactCommentStatuses = [
  'open',
  'addressed',
  'resolved',
] as const;

export type ArtifactCommentStatus = (typeof artifactCommentStatuses)[number];
