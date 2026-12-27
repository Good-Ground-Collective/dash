import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { benchToolingReleases } from '#src/benches/definitions/bench-tooling-releases/bench-tooling-releases.ts';
import { BenchCommandsRoutes } from '#src/benches/exposures/bench-commands/bench-commands-routes.ts';
import { BenchConfigRoutes } from '#src/benches/exposures/bench-config/bench-config-routes.ts';
import { BenchHarnessUpdatesRoutes } from '#src/benches/exposures/bench-harness-updates/bench-harness-updates-routes.ts';
import { BenchReportsRoutes } from '#src/benches/exposures/bench-reports/bench-reports-routes.ts';
import { BenchSettingsRoutes } from '#src/benches/exposures/bench-settings/bench-settings-routes.ts';
import { BenchToolingRoutes } from '#src/benches/exposures/bench-tooling/bench-tooling-routes.ts';
import { BenchesRoutes } from '#src/benches/exposures/benches/benches-routes.ts';
import type { BenchCommandRepository } from '#src/benches/repositories/bench-commands/bench-command-repository.ts';
import type { BenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import type { BenchMetricRollupRepository } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollup-repository.ts';
import type { BenchMetricSampleRepository } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-repository.ts';
import type { PersonalBenchRepository } from '#src/benches/repositories/personal-benches/personal-bench-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { CallerCheckedBenchCommands } from '#src/benches/services/bench-commands/bench-commands.ts';
import { StoredBenchConfigPulls } from '#src/benches/services/bench-config-pulls/bench-config-pulls.ts';
import { RollupBoundaryBenchMetricHistory } from '#src/benches/services/bench-metric-history/bench-metric-history.ts';
import { BenchReportRetentionWorkflows } from '#src/benches/services/bench-report-retention-workflows/bench-report-retention-workflows.ts';
import { CallerCheckedBenchReports } from '#src/benches/services/bench-reports/bench-reports.ts';
import { OwnedBenchToolingViews } from '#src/benches/services/bench-tooling/bench-tooling-views.ts';
import {
  CachedHarnessLatestVersions as CachedLatestReleaseVersions,
  type HarnessLatestVersions as LatestReleaseVersions,
} from '#src/benches/services/harness-latest-versions/harness-latest-versions.ts';
import { OwnedHarnessUpdates } from '#src/benches/services/harness-updates/harness-updates.ts';
import { RepositoryOwnedBenchSettings } from '#src/benches/services/owned-bench-settings/owned-bench-settings.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const benchesModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  stateRepository: z.custom<BenchStateRepository>(),
  sampleRepository: z.custom<BenchMetricSampleRepository>(),
  rollupRepository: z.custom<BenchMetricRollupRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  configRepository: z.custom<BenchConfigRepository>(),
  commandRepository: z.custom<BenchCommandRepository>(),
  personalBenches: z.custom<PersonalBenchRepository>(),
  latestVersions: z
    .custom<LatestReleaseVersions>()
    .default(() => new CachedLatestReleaseVersions()),
  toolingVersions: z
    .custom<LatestReleaseVersions>()
    .default(
      () => new CachedLatestReleaseVersions({ releases: benchToolingReleases }),
    )
    .describe(
      'The latest bench daemon and plugin versions. Defaults to the cached published releases; tests may pass fixed versions.',
    ),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  sessionRepository: z
    .custom<Pick<AgentSessionRepository, 'listPluginsOnBench'>>()
    .describe(
      'Where the bench page reads the plugin version each session reports.',
    ),
});

/**
 * Benches: the machines agents run on. A bench's own key reports `bench.info`, `bench.metrics`,
 * `bench.processes` and `bench.harnesses` to `/api/benches/:benchId/...`. Each bench keeps its latest
 * state, served with `GET /api/benches` to the members of its workspace, who also read its
 * measurements at `GET /api/benches/:benchId/metrics`. Bench ids are unique within a workspace.
 * Samples are kept at full detail for 48 hours and as 5-minute rollups for 90 days.
 *
 * Dash also holds what each bench watches: a default watch list per operating system and, per bench,
 * only what it changes from them, so a change to the defaults reaches every bench that hasn't
 * overridden them. A bench's daemon pulls its `bench.config` from `GET /api/benches/:benchId/config`,
 * and any member of a bench's workspace reads and changes its settings at `/api/benches/settings`.
 *
 * Benches are shared by default: any member may queue work to them. The person who paired a bench
 * may mark it Personal, so that it takes only their work, once no one else's work on it is
 * unfinished.
 *
 * A bench paired with the harness update permission can be asked to update a harness. A member
 * asks at `/api/benches/:benchId/harness-updates`, which also shows each harness against its latest
 * release, and the daemon fetches the pending updates from `/api/benches/:benchId/commands` with
 * its key and reports how each went. Dash only ever names a harness: the daemon decides what
 * updating it runs.
 *
 * Members also read `/api/benches/:benchId/tooling`: the bench daemon and each tracked Claude Code
 * plugin against their latest published versions, as the bench last reported them in `bench.info`,
 * and the open sessions whose hooks report an older dash-heartbeats than the bench has installed.
 */
export class BenchesModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  private readonly retention: BenchReportRetentionWorkflows;

  constructor(input: z.input<typeof benchesModulePropsSchema>) {
    const props = benchesModulePropsSchema.parse(input);
    this.retention = new BenchReportRetentionWorkflows({
      samples: props.sampleRepository,
      rollups: props.rollupRepository,
    });

    const reportRoutes = new BenchReportsRoutes({
      authentication: props.authentication,
      reports: new CallerCheckedBenchReports({
        states: props.stateRepository,
        samples: props.sampleRepository,
        liveEvents: props.liveEvents,
      }),
    });
    const benchRoutes = new BenchesRoutes({
      states: props.stateRepository,
      history: new RollupBoundaryBenchMetricHistory({
        states: props.stateRepository,
        samples: props.sampleRepository,
        rollups: props.rollupRepository,
      }),
      identity: props.identity,
      workspaces: props.workspaces,
    });
    const configRoutes = new BenchConfigRoutes({
      authentication: props.authentication,
      pulls: new StoredBenchConfigPulls({ repository: props.configRepository }),
    });
    const settingsRoutes = new BenchSettingsRoutes({
      identity: props.identity,
      workspaces: props.workspaces,
      settings: new RepositoryOwnedBenchSettings({
        repository: props.configRepository,
        principals: props.principals,
        personalBenches: props.personalBenches,
      }),
    });
    const commandRoutes = new BenchCommandsRoutes({
      authentication: props.authentication,
      commands: new CallerCheckedBenchCommands({
        commands: props.commandRepository,
        states: props.stateRepository,
        liveEvents: props.liveEvents,
      }),
    });
    const harnessUpdateRoutes = BenchesModule.harnessUpdateRoutes(props);
    const toolingRoutes = BenchesModule.toolingRoutes(props);
    this.plugin = async (app) => {
      reportRoutes.register(app);
      benchRoutes.register(app);
      configRoutes.register(app);
      settingsRoutes.register(app);
      commandRoutes.register(app);
      harnessUpdateRoutes.register(app);
      toolingRoutes.register(app);
    };
  }

  async activate(): Promise<void> {
    await this.retention.activate();
  }

  registerWorkflows(): void {
    this.retention.registerWorkflows();
  }

  private static harnessUpdateRoutes(
    props: z.output<typeof benchesModulePropsSchema>,
  ): BenchHarnessUpdatesRoutes {
    return new BenchHarnessUpdatesRoutes({
      identity: props.identity,
      workspaces: props.workspaces,
      updates: new OwnedHarnessUpdates({
        principals: props.principals,
        states: props.stateRepository,
        commands: props.commandRepository,
        versions: props.latestVersions,
      }),
    });
  }

  private static toolingRoutes(
    props: z.output<typeof benchesModulePropsSchema>,
  ): BenchToolingRoutes {
    return new BenchToolingRoutes({
      identity: props.identity,
      workspaces: props.workspaces,
      views: new OwnedBenchToolingViews({
        principals: props.principals,
        states: props.stateRepository,
        sessions: props.sessionRepository,
        versions: props.toolingVersions,
      }),
    });
  }
}
