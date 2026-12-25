import { z } from 'zod';

import { currentSessionWindowMilliseconds } from '#src/agents/definitions/session-window/session-window.ts';
import type { AgentSessionPlugin } from '#src/agents/contracts/agent-session-plugin.ts';
import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type {
  BenchTool,
  BenchTooling,
  OutdatedSession,
} from '#src/benches/contracts/bench-tooling.ts';
import {
  benchDaemonToolId,
  benchToolingReleases,
  dashHeartbeatsPluginId,
} from '#src/benches/definitions/bench-tooling-releases/bench-tooling-releases.ts';
import { HarnessVersions } from '#src/benches/definitions/harness-versions/harness-versions.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { HarnessLatestVersions as LatestReleaseVersions } from '#src/benches/services/harness-latest-versions/harness-latest-versions.ts';

const ownedBenchToolingPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  sessions: z
    .custom<Pick<AgentSessionRepository, 'listPluginsOnBench'>>()
    .describe('Where the plugin version each session reports is read from.'),
  versions: z
    .custom<LatestReleaseVersions>()
    .describe(
      'The latest daemon and plugin versions, keyed by the ids in the bench tooling releases.',
    ),
});

export interface BenchToolingViews {
  /** The bench's daemon and tracked plugins against their latest versions. Rejects with `BenchNotFoundError` for an unknown bench and for another workspace's. */
  view(props: { workspaceId: string; benchId: string }): Promise<BenchTooling>;
}

/** The tooling of the benches of a workspace: what each one reported installing, against what is published. */
export class OwnedBenchToolingViews implements BenchToolingViews {
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;
  private readonly states: Pick<BenchStateRepository, 'find'>;
  private readonly sessions: Pick<AgentSessionRepository, 'listPluginsOnBench'>;
  private readonly versions: LatestReleaseVersions;

  constructor(props: z.input<typeof ownedBenchToolingPropsSchema>) {
    const parsed = ownedBenchToolingPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.states = parsed.states;
    this.sessions = parsed.sessions;
    this.versions = parsed.versions;
  }

  async view(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<BenchTooling> {
    const principals = await this.principals.listInWorkspace({
      workspaceId: props.workspaceId,
    });
    if (!principals.some((principal) => principal.benchId === props.benchId)) {
      throw new BenchNotFoundError({ benchId: props.benchId });
    }

    const [state, latest, sessions] = await Promise.all([
      this.states.find({
        workspaceId: props.workspaceId,
        benchId: props.benchId,
      }),
      this.versions.latest(),
      this.sessions.listPluginsOnBench({
        workspaceId: props.workspaceId,
        benchId: props.benchId,
        since: new Date(Date.now() - currentSessionWindowMilliseconds),
      }),
    ]);
    const info = state?.info ?? null;
    const reported = new Map(
      (info?.plugins ?? []).map((plugin) => [plugin.id, plugin.version]),
    );

    const daemon = OwnedBenchToolingViews.tool({
      id: benchDaemonToolId,
      installed: info?.daemonVersion ?? null,
      latest: latest[benchDaemonToolId] ?? null,
    });
    const plugins = [...benchToolingReleases.keys()]
      .filter((id) => id !== benchDaemonToolId)
      .map((id) =>
        OwnedBenchToolingViews.tool({
          id,
          installed: reported.get(id) ?? null,
          latest: latest[id] ?? null,
        }),
      );

    return {
      benchId: props.benchId,
      behind: OwnedBenchToolingViews.behindOverall([daemon, ...plugins]),
      daemon,
      plugins,
      dashHooksVersion: info?.dashHooksVersion ?? null,
      outdatedSessions: OwnedBenchToolingViews.outdated({
        sessions,
        installed: reported.get(dashHeartbeatsPluginId) ?? null,
      }),
    };
  }

  /** The sessions running a dash-heartbeats older than the bench's. With no installed version to compare against, or a version that is not one, nothing is listed. */
  private static outdated(props: {
    sessions: AgentSessionPlugin[];
    installed: string | null;
  }): OutdatedSession[] {
    const { installed } = props;
    if (installed === null) {
      return [];
    }

    return props.sessions
      .filter(
        ({ plugin }) =>
          plugin.id === dashHeartbeatsPluginId &&
          HarnessVersions.isBehind({
            installed: plugin.version,
            latest: installed,
          }) === true,
      )
      .map((session) => ({
        reportedBy: session.reportedBy,
        sessionId: session.sessionId,
        reporterName: session.reporterName,
        harness: session.harness,
        status: session.status,
        repository: session.workspace?.repository ?? null,
        directory: session.workspace?.directory ?? null,
        runningVersion: session.plugin.version,
        installedVersion: installed,
        updatedAt: session.updatedAt,
      }));
  }

  private static tool(props: {
    id: string;
    installed: string | null;
    latest: string | null;
  }): BenchTool {
    return {
      id: props.id,
      installedVersion: props.installed,
      latestVersion: props.latest,
      behind:
        props.installed === null || props.latest === null
          ? null
          : HarnessVersions.isBehind({
              installed: props.installed,
              latest: props.latest,
            }),
    };
  }

  private static behindOverall(tools: BenchTool[]): boolean | null {
    if (tools.some((tool) => tool.behind === true)) {
      return true;
    }
    return tools.some((tool) => tool.behind === false) ? false : null;
  }
}
