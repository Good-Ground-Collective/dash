/** What a session summary takes in and gives out: the most of an assistant message that is sent to the provider, the longest summary kept, how long a session stays quiet before its finished turn is summarised, and how many times a failing model call is tried. */
export const summaryLimits = {
  maxInputCharacters: 2000,
  maxSummaryCharacters: 160,
  debounceSeconds: 20,
  attempts: { max: 3, intervalSeconds: 2, backoffRate: 2 },
} as const;
