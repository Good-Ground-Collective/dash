import { AgentRunCredentialIssuerWorld } from '#src/agent-profiles/__tests__/support/run-credential-issuer/agent-run-credential-issuer-world.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { InMemoryBenchConfigs } from '#src/benches/__tests__/support/in-memory-bench-configs.ts';
import type { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import type { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import type { InMemoryTaskImageServices } from '#src/tasks/__tests__/support/images/in-memory-task-image-services.ts';
import { InMemoryChatServices } from '#src/tasks/__tests__/support/chat/in-memory-chat-services.ts';
import { InMemoryObjectiveLinks } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { RecordedRevokedRuns } from '#src/agent-profiles/__tests__/support/revocation/recorded-revoked-runs.ts';
import { StoredBenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import { TasksModule } from '#src/tasks/module.ts';
import { LeasedBenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { StoredOwnedTaskSettings } from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { RepositoryOwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { OwnerTaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { OwnedTaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import { InMemoryJiraRuns } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-runs.ts';
import { FencedRunCredentialRelease } from '#src/tasks/services/run-credential-release/run-credential-release.ts';
import { EndingTaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The tasks module over the in-memory task world, with the owner's accounts, the bench records and the questions agents asked. */
export class TasksModuleWiring {
  static over(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    records: InMemoryBenchRecords;
    questions: InMemoryAgentQuestions;
    liveEvents: InProcessLiveEvents;
    images: InMemoryTaskImageServices;
    agents: AgentProfileLookup;
  }): TasksModule {
    const { accounts, world, records, liveEvents } = props;
    const { threads, tasks } = world;
    const changes = new ListenedTaskChanges();
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });
    const chat = new InMemoryChatServices({
      world,
      principals: accounts.repository,
      states: records,
      questions: props.questions,
      liveEvents,
      announcements,
      images: props.images.owned,
    });

    return new TasksModule({
      authentication: accounts.auth.agentAuthentication,
      agents: props.agents,
      capabilities: chat.capabilities,
      tokenWaits: world.claudeTokens.waits,
      settings: TasksModuleWiring.settingsOf(props),
      queue: TasksModuleWiring.queueOf({
        ...props,
        announcements,
        capabilities: chat.capabilities,
      }),
      benchQueue: TasksModuleWiring.benchQueueOf({
        world,
        announcements,
        capabilities: chat.capabilities,
      }),
      runCredentialRelease: TasksModuleWiring.releaseOf(props),
      chats: chat.chats,
      benchChat: chat.benchChat,
      questionWatch: chat.questionWatch,
      sweep: TasksModuleWiring.sweepOf({ ...props, announcements }),
      changes,
      threads: new RepositoryOwnedTaskThreads({ threads, tasks }),
      benchPicker: new OwnerTaskBenchPicker({
        principals: accounts.repository,
        states: records,
        configs: new InMemoryBenchConfigs(),
        slots: new StoredBenchSlots({ repository: world.benchSlots }),
      }),
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      liveEvents,
      images: props.images.owned,
      benchImages: props.images.bench,
      imageRemoval: props.images.removal,
      credentialRevocations: new RecordedRevokedRuns(),
    });
  }

  private static releaseOf(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
  }): FencedRunCredentialRelease {
    const { claudeTokens, tasks } = props.world;
    const agentRuns = new AgentRunCredentialIssuerWorld({
      claudeTokens,
      workspaces: props.accounts.workspaces,
    });
    return FencedRunCredentialRelease.on({
      tasks,
      runCredentialIssuer: agentRuns.issuer,
      runClaudeTokens: agentRuns.runClaudeTokens(),
      ownedGithub: () => undefined,
      principals: props.accounts.repository,
      jiraIssuer: new InMemoryJiraRuns({ world: props.world }).issuer,
    });
  }

  private static benchQueueOf(props: {
    world: InMemoryTaskWorld;
    announcements: ThreadedTaskAnnouncements;
    capabilities: BenchCapabilities;
  }): LeasedBenchTaskQueue {
    const { world, announcements, capabilities } = props;
    return new LeasedBenchTaskQueue({
      tasks: world.tasks,
      slots: new StoredBenchSlots({ repository: world.benchSlots }),
      benchSettings: world.benchSettings,
      announcements,
      messages: world.chatMessages,
      chatTasks: world.chatTasks,
      capabilities,
      ...world.claudeTokens.queueServices,
    });
  }

  private static sweepOf(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    announcements: ThreadedTaskAnnouncements;
  }): EndingTaskSweep {
    const { tasks, chatTasks } = props.world;
    return new EndingTaskSweep({
      tasks,
      chatTasks,
      messages: props.world.chatMessages,
      principals: props.accounts.repository,
      announcements: props.announcements,
    });
  }

  private static settingsOf(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
  }): StoredOwnedTaskSettings {
    const { accounts, world } = props;
    return new StoredOwnedTaskSettings({
      benches: new PrincipalOwnedTaskBenches({
        principals: accounts.repository,
        settings: world.settings,
      }),
      settings: world.settings,
      benchSettings: world.benchSettings,
    });
  }

  private static queueOf(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    announcements: ThreadedTaskAnnouncements;
    capabilities: BenchCapabilities;
    agents: AgentProfileLookup;
  }): OwnedTaskQueue {
    const { accounts, world } = props;
    const { threads, tasks, settings } = world;
    return new OwnedTaskQueue({
      benches: new PrincipalOwnedTaskBenches({
        principals: accounts.repository,
        settings,
      }),
      threads,
      tasks,
      announcements: props.announcements,
      objectives: new StoredObjectiveLinks({
        objectives: new InMemoryObjectiveLinks({
          visibleTo: () => foundingWorkspaceId,
        }),
      }),
      capabilities: props.capabilities,
      agents: props.agents,
      workspaces: accounts.workspaces,
    });
  }
}
