/** The statuses that end a session: once its own row holds one, nothing under it is still waiting on a person. */
export const endingStatuses: readonly string[] = [
  'complete',
  'failed',
  'error',
];
