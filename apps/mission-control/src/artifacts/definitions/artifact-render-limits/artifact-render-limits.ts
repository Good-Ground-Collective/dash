const thumbnailMaxBytes = 4 * 1024 * 1024;

/** How long a render may be held, how long one may wait for any renderer, how often it is tried, how far a page may overflow, and how large a thumbnail may be, in the terms the render queue works to. */
export const artifactRenderLimits = {
  claimStaleAfterMilliseconds: 120_000,
  unclaimedFailsAfterMilliseconds: 600_000,
  maxAttempts: 3,
  overflowTolerancePixels: 1,
  thumbnailMaxBytes,
  thumbnailMaxBase64Characters: Math.ceil(thumbnailMaxBytes / 3) * 4,
} as const;
