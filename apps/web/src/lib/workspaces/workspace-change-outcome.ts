/**
 * What a change to the active workspace came to. `stale` means the page no longer shows what
 * Mission Control holds, such as after the person's role changed, so it loads again. `not-fresh`
 * means the person must confirm with a passkey first.
 */
export type WorkspaceChangeOutcome =
  | { kind: 'done' }
  | { kind: 'not-fresh' }
  | { kind: 'stale'; message: string | null }
  | { kind: 'failed'; message: string };
