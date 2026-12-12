interface StubTool {
  id: string;
  installedVersion: string | null;
  latestVersion: string;
}

interface StubTooling {
  daemon: StubTool;
  plugins: StubTool[];
  dashHooksVersion: string | null;
}

/** The update actions the stub finishes, by the id Dash asks for them with. */
export type StubUpdateAction = 'bench-daemon' | 'claude-plugins';

/** The instant the stub's sessions were heard relative to; a test that shows how long ago pins its browser clock to it. */
export const stubNow = '2026-06-01T12:00:00.000Z';

/**
 * What each stub bench reports installing for its daemon and plugins, against what is
 * published, for `GET /api/benches/:benchId/tooling`. `studio-mac` has an older daemon and an
 * older flight-rules, `linux-box` is current, and `new-bench` has not reported.
 */
export class BenchToolingStub {
  private tooling = BenchToolingStub.seed();

  reset(): void {
    this.tooling = BenchToolingStub.seed();
  }

  /** Installs the latest version of what the action updates. */
  complete(props: { benchId: string; action: StubUpdateAction }): void {
    const tooling = this.tooling.get(props.benchId);
    if (tooling === undefined) return;

    const tools =
      props.action === 'bench-daemon' ? [tooling.daemon] : tooling.plugins;
    for (const tool of tools) {
      if (tool.installedVersion !== null) {
        tool.installedVersion = tool.latestVersion;
      }
    }
  }

  view(benchId: string): object | null {
    const tooling = this.tooling.get(benchId);
    if (tooling === undefined) return null;

    const tools = [tooling.daemon, ...tooling.plugins].map((tool) => ({
      ...tool,
      behind:
        tool.installedVersion === null
          ? null
          : tool.installedVersion !== tool.latestVersion,
    }));
    const [daemon, ...plugins] = tools;
    return {
      benchId,
      behind: tools.some(({ behind }) => behind === true)
        ? true
        : tools.some(({ behind }) => behind === false)
          ? false
          : null,
      daemon,
      plugins,
      dashHooksVersion: tooling.dashHooksVersion,
      outdatedSessions: BenchToolingStub.outdatedSessions(benchId),
    };
  }

  /** Whether `id` is an update action rather than a harness. */
  static isAction(id: string): id is StubUpdateAction {
    return id === 'bench-daemon' || id === 'claude-plugins';
  }

  /** `studio-mac` has two sessions started before its dash-heartbeats was updated to 1.0.0; no other bench has any. */
  private static outdatedSessions(benchId: string): object[] {
    if (benchId !== 'studio-mac') return [];

    const heardMinutesAgo = (minutes: number): string =>
      new Date(Date.parse(stubNow) - minutes * 60_000).toISOString();
    const session = {
      reportedBy: '00000000-0000-4000-8000-0000000000b1',
      harness: 'claude-code',
      status: 'complete',
    };
    return [
      {
        ...session,
        sessionId: 'old-widgets',
        reporterName: 'seth-laptop',
        repository: 'acme/widgets',
        directory: '/Users/seth/work/widgets',
        runningVersion: '0.9.0',
        installedVersion: '1.0.0',
        updatedAt: heardMinutesAgo(5),
      },
      {
        ...session,
        sessionId: 'old-scratch',
        reporterName: 'seth-laptop',
        repository: null,
        directory: '/Users/seth/scratch',
        runningVersion: '0.8.2',
        installedVersion: '1.0.0',
        updatedAt: heardMinutesAgo(90),
      },
    ];
  }

  private static seed(): Map<string, StubTooling> {
    return new Map([
      [
        'studio-mac',
        BenchToolingStub.reported({
          daemon: '0.3.0',
          flightRules: '3.46.0',
          dashHooks: '1.2.0',
        }),
      ],
      [
        'linux-box',
        BenchToolingStub.reported({
          daemon: '0.4.0',
          flightRules: '3.47.0',
          dashHooks: '1.2.0',
        }),
      ],
      [
        'new-bench',
        BenchToolingStub.reported({
          daemon: null,
          flightRules: null,
          dashHooks: null,
        }),
      ],
    ]);
  }

  /** A bench that reports these versions, against the latest daemon 0.4.0, flight-rules 3.47.0 and dash-heartbeats 1.0.0. Its dash-heartbeats is current whenever it has reported. */
  private static reported(props: {
    daemon: string | null;
    flightRules: string | null;
    dashHooks: string | null;
  }): StubTooling {
    return {
      daemon: {
        id: 'bench-daemon',
        installedVersion: props.daemon,
        latestVersion: '0.4.0',
      },
      plugins: [
        {
          id: 'flight-rules@flight-rules',
          installedVersion: props.flightRules,
          latestVersion: '3.47.0',
        },
        {
          id: 'dash-heartbeats@dash',
          installedVersion: props.flightRules === null ? null : '1.0.0',
          latestVersion: '1.0.0',
        },
      ],
      dashHooksVersion: props.dashHooks,
    };
  }
}
