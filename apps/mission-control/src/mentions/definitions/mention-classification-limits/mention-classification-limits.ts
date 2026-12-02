/** What judging a mention takes in, and when it counts as needing the person. */
export const mentionClassificationLimits = {
  maxInputBytes: 4096,
  maxSubjectCharacters: 300,
  maxAuthorCharacters: 100,
  maxPreviousCommentBytes: 800,
  actionableThreshold: 0.7,
  fallbackUrgency: 3,
  pendingBatchSize: 25,
  maxFailedAttempts: 5,
  requestTimeoutMilliseconds: 30_000,
  filteredListSize: 50,
} as const;
