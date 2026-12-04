/** How many hunks are picked, how long a reason runs, and how much of a hunk is kept with its pick. */
export const reviewPickLimits = {
  maxPicks: 5,
  maxReasonCharacters: 160,
  maxSnapshotLines: 40,
} as const;
