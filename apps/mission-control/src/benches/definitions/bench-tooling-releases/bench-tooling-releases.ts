import type { HarnessPublication as ReleasePublication } from '#src/benches/definitions/bench-harness-releases/bench-harness-releases.ts';
import { flightRulesPluginId } from '#src/benches/definitions/flight-rules-plugin/flight-rules-plugin.ts';

/** The id the bench daemon goes by in a bench's tooling view. */
export const benchDaemonToolId = 'bench-daemon';

/** The plugin whose hooks report each session's running version, as `claude plugin list` and `agent.heartbeat` name it. */
export const dashHeartbeatsPluginId = 'dash-heartbeats@dash';

/**
 * The bench daemon and the Claude Code plugins Dash tracks on a bench, by id, and where each one's
 * latest version is published. The daemon's tag prefix is the one its own self-update follows, so
 * Dash and the daemon agree on what latest means; the dash repository also publishes web releases
 * that are not the daemon's. A plugin's version is the one in its `plugin.json` on the default branch.
 * Plugin ids are the ones `claude plugin list` prints and the daemon reports in `bench.info`.
 * A newly tracked plugin id must also be added to the daemon's `trackedPlugins` in
 * `apps/bench-daemon/internal/harness/plugins.go` and shipped in a daemon release first; until then,
 * benches show it with an unknown installed version.
 */
export const benchToolingReleases = new Map<string, ReleasePublication>([
  [
    benchDaemonToolId,
    {
      kind: 'github-tagged',
      repository: 'Good-Ground-Collective/dash',
      tagPrefix: 'bench-daemon-v',
    },
  ],
  [
    flightRulesPluginId,
    {
      kind: 'github-file',
      repository: 'Good-Ground-Collective/flight-rules',
      path: 'dist/claude/.claude-plugin/plugin.json',
    },
  ],
  [
    dashHeartbeatsPluginId,
    {
      kind: 'github-file',
      repository: 'Good-Ground-Collective/dash',
      path: 'plugins/dash-heartbeats/.claude-plugin/plugin.json',
    },
  ],
]);
