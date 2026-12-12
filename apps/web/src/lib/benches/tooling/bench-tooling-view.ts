import { z } from 'zod';
import type {
  BenchTool,
  BenchTooling,
} from '#lib/api/benches/bench-tooling-contracts.ts';

/** How one tool's installed version stands against the latest release. */
export type BenchToolingMark = 'behind' | 'current' | 'unknown' | 'information';

/** One line of the bench page's versions: a tool with the version it has and the one Dash found latest. */
export interface BenchToolingRow {
  id: string;
  name: string;
  installedVersion: string | null;
  /** `null` for a tool shown only for information. */
  latestVersion: string | null;
  mark: BenchToolingMark;
}

/** One session on an older dash-heartbeats than its bench has installed. */
export interface OutdatedSessionRow {
  key: string;
  name: string;
  /** The repository, else the directory, it is working in. `null` when it reported neither. */
  workingIn: string | null;
  runningVersion: string;
  installedVersion: string;
  heardAt: Date;
}

const viewPropsSchema = z.object({
  tooling: z
    .custom<BenchTooling>()
    .describe('What Mission Control sent for the bench.'),
});

/** A bench's daemon and plugin versions as the bench page words them. */
export class BenchToolingView {
  private readonly tooling: BenchTooling;

  constructor(props: z.input<typeof viewPropsSchema>) {
    this.tooling = viewPropsSchema.parse(props).tooling;
  }

  /** The daemon, then each tracked plugin, then dash-hooks, which is shown for information and never marked. */
  get rows(): BenchToolingRow[] {
    return [
      BenchToolingView.row({ tool: this.tooling.daemon, name: 'Bench daemon' }),
      ...this.tooling.plugins.map((tool) =>
        BenchToolingView.row({
          tool,
          name: tool.id.split('@')[0] ?? tool.id,
        }),
      ),
      {
        id: 'dash-hooks',
        name: 'dash-hooks',
        installedVersion: this.tooling.dashHooksVersion,
        latestVersion: null,
        mark: 'information',
      },
    ];
  }

  /** The sessions Mission Control found on an older dash-heartbeats than this bench installed, most recently heard from first. */
  get outdatedSessions(): OutdatedSessionRow[] {
    const installed =
      this.tooling.plugins.find(({ id }) => id === 'dash-heartbeats@dash')
        ?.installedVersion ?? '';

    return this.tooling.outdatedSessions.map((session) => ({
      key: `${session.reportedBy}/${session.sessionId}`,
      name: session.reporterName,
      workingIn: session.repository ?? session.directory,
      runningVersion: session.runningVersion,
      installedVersion: installed,
      heardAt: new Date(session.updatedAt),
    }));
  }

  /** A line that changes when the bench reports a different version of its daemon or a plugin, and not otherwise. */
  get installedVersions(): string {
    return [this.tooling.daemon, ...this.tooling.plugins]
      .map((tool) => `${tool.id}@${tool.installedVersion ?? ''}`)
      .join(' ');
  }

  private static row(props: {
    tool: BenchTool;
    name: string;
  }): BenchToolingRow {
    const { tool } = props;
    return {
      id: tool.id,
      name: props.name,
      installedVersion: tool.installedVersion,
      latestVersion: tool.latestVersion,
      mark:
        tool.behind === null ? 'unknown' : tool.behind ? 'behind' : 'current',
    };
  }
}
