import { z } from 'zod';

import type { AgentProfilesModule } from '#src/agent-profiles/module.ts';
import type { AgentsModule } from '#src/agents/module.ts';
import type { AuthModule } from '#src/auth/module.ts';
import type { BenchesModule } from '#src/benches/module.ts';
import type { BriefingModule } from '#src/briefing/module.ts';
import type { ConnectionsModule } from '#src/connections/module.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { FlightRulesSignInModule } from '#src/flight-rules-sign-in/module.ts';
import type { GithubFeedModule } from '#src/github-feed/module.ts';
import { HealthModule } from '#src/health/module.ts';
import type { IntegrationsModule } from '#src/integrations/module.ts';
import { JiraAgentAccessModule } from '#src/jira-agent-access/module.ts';
import { JiraAppModule } from '#src/jira-app/module.ts';
import { JiraDueRetirement } from '#src/jira-due/services/jira-due-retirement/jira-due-retirement.ts';
import { LiveModule } from '#src/live/module.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { MemoryModule } from '#src/memory/module.ts';
import type { MentionsModule } from '#src/mentions/module.ts';
import { MissionsModule } from '#src/missions/module.ts';
import { NeedsYouDiagnosticsModule } from '#src/needs-you-diagnostics/module.ts';
import type { ObjectivesModule } from '#src/objectives/module.ts';
import { OnboardingModule } from '#src/onboarding/module.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { LatestVersionGauge } from '#src/platform/services/workflows/latest-version-gauge.ts';
import type { StrandedWorkflowRecovery } from '#src/platform/services/workflows/stranded-workflow-recovery.ts';
import { StrandedWorkflowGauge } from '#src/platform/services/workflows/stranded-workflow-gauge.ts';
import { UnregisteredStrandedWorkflowGauge } from '#src/platform/services/workflows/unregistered-stranded-workflow-gauge.ts';
import type { WorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { PresenceModule } from '#src/presence/module.ts';
import type { PushModule } from '#src/push/module.ts';
import type { QuestionsModule } from '#src/questions/module.ts';
import type { RendererModule } from '#src/renderer/module.ts';
import type { ReviewPicksModule } from '#src/review-picks/module.ts';
import type { SummariesModule } from '#src/summaries/module.ts';
import type { ArtifactsModule } from '#src/artifacts/module.ts';
import { TaskMissionsModule } from '#src/tasks/missions/module.ts';
import type { TasksModule } from '#src/tasks/module.ts';
import type { WorkspacesModule } from '#src/workspaces/module.ts';

const missionControlModulesPropsSchema = z.object({
  config: z.custom<AppConfig>(),
  database: z.custom<Database>(),
  workflows: z.custom<WorkflowRuntime>(),
  strandedWorkflows: z.custom<StrandedWorkflowRecovery>(),
  liveEvents: z.custom<LiveEvents>(),
  connectionRepository: z.custom<ConnectionRepository>(),
  auth: z.custom<AuthModule>(),
  workspaces: z.custom<WorkspacesModule>(),
  agents: z.custom<AgentsModule>(),
  agentProfiles: z.custom<AgentProfilesModule>(),
  benches: z.custom<BenchesModule>(),
  connections: z.custom<ConnectionsModule>(),
  integrations: z.custom<IntegrationsModule>(),
  githubFeed: z.custom<GithubFeedModule>(),
  objectives: z.custom<ObjectivesModule>(),
  briefing: z.custom<BriefingModule>(),
  push: z.custom<PushModule>(),
  artifacts: z.custom<ArtifactsModule>(),
  summaries: z.custom<SummariesModule>(),
  mentions: z.custom<MentionsModule>(),
  reviewPicks: z.custom<ReviewPicksModule>(),
  questions: z.custom<QuestionsModule>(),
  renderer: z.custom<RendererModule>(),
  memory: z.custom<MemoryModule>(),
  tasks: z.custom<TasksModule>(),
});

type MissionControlModulesProps = z.output<
  typeof missionControlModulesPropsSchema
>;

/** The modules Mission Control serves over HTTP and the ones that register workflows, listed in the order the process starts them. */
export class MissionControlModules {
  readonly httpModules: readonly HttpModule[];
  readonly workflowModules: readonly WorkflowModule[];
  /** The one place to ask for an agent's Jira login. */
  readonly jiraAgentAccess: JiraAgentAccessModule;

  constructor(input: z.input<typeof missionControlModulesPropsSchema>) {
    const props = missionControlModulesPropsSchema.parse(input);
    const taskMissions = TaskMissionsModule.on(props);
    const jiraApp = new JiraAppModule({
      settings: props.config.jiraApp,
      database: props.database,
      integrations: props.integrations,
    });
    this.jiraAgentAccess = JiraAgentAccessModule.on({
      database: props.database,
      integrations: props.integrations,
      connections: props.connections,
      jiraApp,
      ...props.workspaces.guards(),
    });
    this.httpModules = [jiraApp, ...this.httpModulesOf(props, taskMissions)];
    this.workflowModules = [
      jiraApp,
      ...this.workflowModulesOf(props, taskMissions),
    ];
  }

  private httpModulesOf(
    props: MissionControlModulesProps,
    taskMissions: TaskMissionsModule,
  ): HttpModule[] {
    const { config, database, liveEvents, auth, memory } = props;
    return [
      new HealthModule({
        probes: [database, props.workflows],
        gauges: [
          new StrandedWorkflowGauge({ recovery: props.strandedWorkflows }),
          new UnregisteredStrandedWorkflowGauge({
            recovery: props.strandedWorkflows,
          }),
          new LatestVersionGauge(),
        ],
        build: config.build,
      }),
      auth,
      props.workspaces,
      props.workspaces.settingsHttpModule({ liveEvents }),
      props.agents,
      props.benches,
      props.connections,
      new FlightRulesSignInModule({
        settings: config.flightRulesSignIn,
        publicUrl: config.authBaseUrl,
        integrations: props.integrations,
      }),
      this.jiraAgentAccess,
      props.githubFeed,
      props.objectives,
      OnboardingModule.on({
        database,
        ...props.workspaces.guards(),
        connections: props.connectionRepository,
      }),
      new LiveModule({
        liveEvents,
        membershipChanges: props.workspaces.membershipChanges,
        ...props.workspaces.guards(),
      }),
      props.briefing,
      props.push,
      props.artifacts,
      props.summaries,
      props.mentions,
      NeedsYouDiagnosticsModule.on({ database, ...props.workspaces.guards() }),
      props.reviewPicks,
      new PresenceModule({ authentication: auth.agentAuthentication }),
      props.questions,
      props.renderer,
      memory,
      this.missionsModuleOf(props, taskMissions),
      props.agentProfiles,
      props.tasks,
      taskMissions,
    ];
  }

  private missionsModuleOf(
    props: MissionControlModulesProps,
    taskMissions: TaskMissionsModule,
  ): MissionsModule {
    const { database, liveEvents, auth, memory, workspaces } = props;
    return MissionsModule.on({
      database,
      auth,
      liveEvents,
      workspaces: workspaces.workspaces,
      memory,
      missionTasks: taskMissions.stops,
      missionChats: taskMissions.chats,
    });
  }

  private workflowModulesOf(
    props: MissionControlModulesProps,
    taskMissions: TaskMissionsModule,
  ): WorkflowModule[] {
    return [
      props.agents,
      props.benches,
      props.githubFeed,
      props.objectives,
      props.connections,
      props.briefing,
      props.push,
      props.summaries,
      new JiraDueRetirement(),
      props.mentions,
      props.reviewPicks,
      props.renderer,
      props.tasks,
      taskMissions,
    ];
  }
}
