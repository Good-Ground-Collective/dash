import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { TasksModuleSources } from '#src/tasks/contracts/tasks-module-sources.ts';
import { z } from 'zod';

import type { ClaudeTokenRunReports } from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DrizzleBenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { JiraAgentAccess } from '#src/jira-agent-access/services/jira-agent-access/jira-agent-access.ts';
import { DrizzleObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import { FencedJiraRunCredentialIssuer } from '#src/tasks/services/jira-run-credential-issuer/jira-run-credential-issuer.ts';
import { DrizzleBenchSlotsModule } from '#src/tasks/slots/module.ts';
import type { BenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import { DrizzleTaskImagesModule } from '#src/tasks/images/module.ts';
import type { BenchTaskImages } from '#src/tasks/images/services/bench-task-images/bench-task-images.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import type { TaskImageRemoval } from '#src/tasks/images/services/task-image-removal/task-image-removal.ts';
import { BenchTaskRouteSet } from '#src/tasks/exposures/bench-task-routes/bench-task-route-set.ts';
import { OwnerTaskRoutes } from '#src/tasks/exposures/owner-task-routes/owner-task-routes.ts';
import { DrizzleResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import { DrizzleTaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import {
  type CredentialRevocationStop,
  StoredCredentialRevocationStop,
} from '#src/tasks/services/credential-revocation-stop/credential-revocation-stop.ts';
import { DrizzleTaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import { DrizzleTaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { BenchTaskChat } from '#src/tasks/chat/services/bench-task-chat/bench-task-chat.ts';
import {
  type BenchTaskQueue,
  LeasedBenchTaskQueue,
} from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import {
  type ClaudeTokenWaits,
  SelectionClaudeTokenWaits,
} from '#src/tasks/services/claude-token-waits/claude-token-waits.ts';
import {
  FencedRunCredentialRelease,
  type RunCredentialRelease,
  type RunCredentialSources,
} from '#src/tasks/services/run-credential-release/run-credential-release.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { ChatSessionOptions } from '#src/tasks/chat/services/chat-session-options/chat-session-options.ts';
import type { OwnedTaskChats } from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import {
  DrizzleTaskChatModule,
  type TaskChatModule,
} from '#src/tasks/chat/module.ts';
import type { TaskQuestionWatch } from '#src/tasks/chat/services/task-question-watch/task-question-watch.ts';
import {
  StoredOwnedTaskSettings,
  type OwnedTaskSettings,
} from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import {
  type OwnedTaskThreads,
  RepositoryOwnedTaskThreads,
} from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import {
  OwnerTaskBenchPicker,
  type TaskBenchPicker,
} from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import {
  ListenedTaskChanges,
  type TaskChanges,
} from '#src/tasks/services/task-changes/task-changes.ts';
import { TaskQuestionCloser } from '#src/tasks/services/task-question-closer/task-question-closer.ts';
import {
  OwnedTaskQueue,
  type TaskQueue,
} from '#src/tasks/services/task-queue/task-queue.ts';
import { DepartureAwareTaskSweeps } from '#src/tasks/services/task-sweep/departure-aware-task-sweeps.ts';
import type { TaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';
import { DbosTaskSweepWorkflows } from '#src/tasks/services/task-sweep-workflows/task-sweep-workflows.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { MembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const tasksModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  agents: z.custom<AgentProfileLookup>(),
  capabilities: z.custom<BenchCapabilities>(),
  tokenWaits: z.custom<ClaudeTokenWaits>(),
  queue: z.custom<TaskQueue>(),
  settings: z.custom<OwnedTaskSettings>(),
  benchQueue: z.custom<BenchTaskQueue>(),
  runCredentialRelease: z.custom<RunCredentialRelease>(),
  sweep: z.custom<TaskSweep>(),
  changes: z.custom<TaskChanges>(),
  threads: z.custom<OwnedTaskThreads>(),
  benchPicker: z.custom<TaskBenchPicker>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  liveEvents: z.custom<LiveEvents>(),
  chatOptions: z.custom<ChatSessionOptions>(),
  chats: z.custom<OwnedTaskChats>(),
  benchChat: z.custom<BenchTaskChat>(),
  questionWatch: z.custom<TaskQuestionWatch>(),
  images: z.custom<OwnedTaskImages>(),
  benchImages: z.custom<BenchTaskImages>(),
  imageRemoval: z.custom<TaskImageRemoval>(),
  credentialRevocations: z.custom<CredentialRevocationStop>(),
});

/**
 * Research tasks: questions a person queues to a bench of their workspace, where a full agent with a shell answers them. A bench takes a task under a claim that lapses unless it keeps renewing it, and Dash ends the task as `bench_lost` when it does not, never queueing it again, since the agent may already have changed things. Any member of the workspace may queue to any of its benches, and may read, follow up, retry and stop any of its tasks; a run draws on the Claude token of whoever started the work. Only a bench paired with `bench:tasks` may take tasks. A chat is a task of kind `chat` that a bench keeps alive while members talk to it: their messages wait in Mission Control until the bench acknowledges them, the agent's finished lines are stored as a transcript, and its streamed text reaches the open pages of the workspace's members. A chat whose runner exited is `resumable`, holds no slot, and is queued again by the next message. A member may attach up to 4 images to a message, uploaded one at a time while artifact storage is configured, and the bench that holds the chat reads them under its claim. Work whose starter left its workspace is stopped as they leave, and again by the sweep. A held run whose Claude token is removed or unlent, whose starter unlinks the GitHub account it reaches or whose agent's GitHub App is disconnected is marked by `credentialRevocations`: its chat carries on later, and research fails. `changes` tells every listener about each change to a task and each ending, so live events and open permission prompts follow tasks without these services knowing of them.
 */
export class TasksModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly queue: TaskQueue;
  readonly benchQueue: BenchTaskQueue;
  readonly changes: TaskChanges;
  /** Clears a task's images out of the database and the object store, to run before a task is deleted. */
  readonly imageRemoval: TaskImageRemoval;
  /** What agent profiles and connections stop runs through when a credential is taken away. */
  readonly credentialRevocations: CredentialRevocationStop;
  private readonly workflows: DbosTaskSweepWorkflows;

  constructor(input: z.input<typeof tasksModulePropsSchema>) {
    const props = tasksModulePropsSchema.parse(input);

    this.queue = props.queue;
    this.benchQueue = props.benchQueue;
    this.changes = props.changes;
    this.imageRemoval = props.imageRemoval;
    this.credentialRevocations = props.credentialRevocations;
    this.workflows = new DbosTaskSweepWorkflows({ sweep: props.sweep });

    props.changes.listen(
      new PublishedTaskLiveUpdates({ liveEvents: props.liveEvents }),
    );
    props.questionWatch.start();

    const ownerRoutes = new OwnerTaskRoutes(props);
    const benchRoutes = new BenchTaskRouteSet(props);

    this.plugin = async (app) => {
      ownerRoutes.register(app);
      benchRoutes.register(app);
    };
  }

  registerWorkflows(): void {
    this.workflows.registerWorkflows();
  }

  async activate(): Promise<void> {
    await this.workflows.activate();
  }

  /**
   * Wires the module from what the composition root already holds. Tasks are stored in `database`,
   * benches are read from their service accounts and call with keys `auth` checks, people are known
   * by `auth`'s identity, `workspaces` says which workspace they are in and whether a starter is
   * still a member, `liveEvents` carries changes to the web client, `agents` reads the agent a task
   * runs as, `tokenSelection` picks its Claude token, `runCredentialIssuer` arms the bench holding
   * an agent's run, `runClaudeTokens` and `ownedGithub` the bench holding a run with no agent, and
   * `jiraAccess` adds the Jira login of a run on a Jira objective.
   * `tokenRunReports` takes what the run reports, `sessionQuestions` closes the prompts of an
   * ended task, and images are kept in `store`, null while artifact storage is not configured.
   */
  static on(props: TasksModuleSources): TasksModule {
    const { database, sessionQuestions } = props;
    const { threads, tasks, settings, benchSettings } =
      TasksModule.repositoriesOn(props);
    const principals = new DrizzleServicePrincipalRepository({ database });
    const changes = new ListenedTaskChanges();
    changes.listen(
      new TaskQuestionCloser({ questions: sessionQuestions, principals }),
    );
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });
    const { images, chat } = TasksModule.conversationsOn({
      ...props,
      principals,
      tasks,
      announcements,
    });
    const benches = new PrincipalOwnedTaskBenches({ principals, settings });

    return new TasksModule({
      ...props,
      authentication: props.auth.agentAuthentication,
      settings: new StoredOwnedTaskSettings({
        benches,
        settings,
        benchSettings,
      }),
      queue: TasksModule.queueOn({
        ...props,
        benches,
        threads,
        tasks,
        announcements,
        capabilities: chat.capabilities,
      }),
      ...TasksModule.benchSideOn({
        ...props,
        tasks,
        benchSettings,
        announcements,
        chat,
        principals,
      }),
      changes,
      credentialRevocations: StoredCredentialRevocationStop.on({
        database,
        announcements,
      }),
      threads: new RepositoryOwnedTaskThreads({ threads, tasks }),
      identity: props.auth.identity,
      ...chat,
      ...images,
    });
  }

  /** The chats a bench keeps alive, and the images their messages carry. */
  private static conversationsOn(props: {
    database: Database;
    liveEvents: LiveEvents;
    store: ObjectStore | null;
    principals: DrizzleServicePrincipalRepository;
    tasks: DrizzleTaskRepository;
    announcements: ThreadedTaskAnnouncements;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    const images = DrizzleTaskImagesModule.on(props);
    const chat = DrizzleTaskChatModule.on({ ...props, images: images.images });
    return { images, chat };
  }

  private static repositoriesOn(props: {
    database: Database;
    tokenSelection: ClaudeTokenSelection;
  }) {
    const { database, tokenSelection } = props;
    return {
      threads: new DrizzleResearchThreadRepository({ database }),
      tasks: new DrizzleTaskRepository({
        database,
        claudeTokens: tokenSelection,
      }),
      settings: new DrizzleTaskSettingsRepository({ database }),
      benchSettings: new DrizzleTaskBenchSettingsRepository({ database }),
    };
  }

  private static benchSideOn(
    props: RunCredentialSources & {
      workspaces: Pick<WorkspaceRepository, 'membership'>;
      membershipChanges: Pick<MembershipChanges, 'onDeparture'>;
      tasks: DrizzleTaskRepository;
      benchSettings: DrizzleTaskBenchSettingsRepository;
      announcements: ThreadedTaskAnnouncements;
      chat: TaskChatModule;
      principals: DrizzleServicePrincipalRepository;
      tokenSelection: ClaudeTokenSelection;
      tokenRunReports: ClaudeTokenRunReports;
      database: Database;
      jiraAccess: () => JiraAgentAccess | null;
    },
  ) {
    const { tasks, announcements, chat } = props;
    const { slots } = DrizzleBenchSlotsModule.on(props);
    const tokenWaits = new SelectionClaudeTokenWaits({
      selection: props.tokenSelection,
    });
    return {
      tokenWaits,
      benchPicker: TasksModule.benchPickerOn({ ...props, slots }),
      capabilities: chat.capabilities,
      benchChat: chat.benchChat,
      runCredentialRelease: FencedRunCredentialRelease.on({
        ...props,
        jiraIssuer: FencedJiraRunCredentialIssuer.on(props),
      }),
      benchQueue: new LeasedBenchTaskQueue({
        tasks,
        slots,
        benchSettings: props.benchSettings,
        announcements,
        messages: chat.messages,
        chatTasks: chat.chatTasks,
        capabilities: chat.capabilities,
        tokenWaits,
        tokenRunReports: props.tokenRunReports,
      }),
      ...DepartureAwareTaskSweeps.on(props),
    };
  }

  private static benchPickerOn(props: {
    database: Database;
    principals: DrizzleServicePrincipalRepository;
    slots: BenchSlots;
  }): TaskBenchPicker {
    return new OwnerTaskBenchPicker({
      ...props,
      states: new DrizzleBenchStateRepository(props),
      configs: new DrizzleBenchConfigRepository(props),
    });
  }

  private static queueOn(props: {
    database: Database;
    benches: PrincipalOwnedTaskBenches;
    threads: DrizzleResearchThreadRepository;
    tasks: DrizzleTaskRepository;
    announcements: ThreadedTaskAnnouncements;
    capabilities: BenchCapabilities;
    agents: AgentProfileLookup;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): TaskQueue {
    return new OwnedTaskQueue({
      ...props,
      objectives: new StoredObjectiveLinks({
        objectives: new DrizzleObjectiveLinkReader({
          database: props.database,
        }),
      }),
    });
  }
}
