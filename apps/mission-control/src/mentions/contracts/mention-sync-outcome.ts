/** How one read of a connection went: `skipped` when it was not read, `failed` with what went wrong. */
export type MentionSyncOutcome =
  { status: 'synced' | 'skipped' } | { status: 'failed'; error: string };
