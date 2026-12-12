/**
 * The updates Dash can ask a bench for that are not a harness: `bench-daemon` runs the daemon's
 * signed self-update and restarts the service, and `claude-plugins` updates the Claude Code
 * marketplaces and plugins. They travel in the `harnessId` field of `bench.command`, the bench
 * daemon's compiled table decides what each runs, and their results never enter a bench's harness
 * list.
 */
export const benchUpdateActions: ReadonlySet<string> = new Set([
  'bench-daemon',
  'claude-plugins',
]);
