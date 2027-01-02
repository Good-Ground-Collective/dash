import { z } from 'zod';

import { AgentRunCredentialIssuerWorld } from '#src/agent-profiles/__tests__/support/run-credential-issuer/agent-run-credential-issuer-world.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryJiraRuns } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-runs.ts';
import { StarterGithub } from '#src/tasks/__tests__/support/run-credential-release/starter-github.ts';
import { InMemoryTaskImageServices } from '#src/tasks/__tests__/support/images/in-memory-task-image-services.ts';
import { InMemoryChatServices } from '#src/tasks/__tests__/support/chat/in-memory-chat-services.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { BenchTaskCredentialRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-credential-routes.ts';
import { BenchTaskChatRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-chat-routes.ts';
import { BenchTaskRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-routes.ts';
import { BenchTaskImageRoutes } from '#src/tasks/images/exposures/bench-task-image-routes/bench-task-image-routes.ts';
import { StoredBenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import { LeasedBenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { FencedRunCredentialRelease } from '#src/tasks/services/run-credential-release/run-credential-release.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const benchTaskRoutesWiringPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  world: z.instanceof(InMemoryTaskWorld),
  records: z.instanceof(InMemoryBenchRecords),
  liveEvents: z.instanceof(InProcessLiveEvents),
  announcements: z.custom<TaskAnnouncements>(),
});

/** The routes a bench calls, over the in-memory task world. */
export class BenchTaskRoutesWiring {
  readonly routes: BenchTaskRoutes;
  readonly chatRoutes: BenchTaskChatRoutes;
  readonly imageRoutes: BenchTaskImageRoutes;
  readonly credentialRoutes: BenchTaskCredentialRoutes;
  /** The agents whose runs the credential route serves. */
  readonly agentRuns: AgentRunCredentialIssuerWorld;
  /** The GitHub accounts linked by the people whose runs with no agent are served. */
  readonly github = new StarterGithub();
  /** The Jira side of the runs the credential route serves. */
  readonly jira: InMemoryJiraRuns;
  /** The image services the routes read from, and the store that keeps the bytes. */
  readonly images: InMemoryTaskImageServices;

  constructor(props: z.input<typeof benchTaskRoutesWiringPropsSchema>) {
    const parsed = benchTaskRoutesWiringPropsSchema.parse(props);
    const { accounts, world, announcements } = parsed;
    const authentication = accounts.auth.agentAuthentication;
    this.images = new InMemoryTaskImageServices({ world });
    const chat = new InMemoryChatServices({
      world,
      principals: accounts.repository,
      states: parsed.records,
      liveEvents: parsed.liveEvents,
      announcements,
      images: this.images.owned,
    });

    this.routes = new BenchTaskRoutes({
      authentication,
      queue: new LeasedBenchTaskQueue({
        tasks: world.tasks,
        slots: new StoredBenchSlots({ repository: world.benchSlots }),
        benchSettings: world.benchSettings,
        announcements,
        messages: world.chatMessages,
        chatTasks: world.chatTasks,
        capabilities: chat.capabilities,
        ...world.claudeTokens.queueServices,
      }),
    });
    this.chatRoutes = new BenchTaskChatRoutes({
      authentication,
      chat: chat.benchChat,
    });
    this.imageRoutes = new BenchTaskImageRoutes({
      authentication,
      images: this.images.bench,
    });
    this.agentRuns = new AgentRunCredentialIssuerWorld({
      claudeTokens: world.claudeTokens,
      workspaces: accounts.workspaces,
    });
    this.jira = new InMemoryJiraRuns({ world });
    this.credentialRoutes = new BenchTaskCredentialRoutes({
      authentication,
      release: FencedRunCredentialRelease.on({
        tasks: world.tasks,
        runCredentialIssuer: this.agentRuns.issuer,
        runClaudeTokens: this.agentRuns.runClaudeTokens(),
        ownedGithub: this.github.connections,
        principals: accounts.repository,
        jiraIssuer: this.jira.issuer,
      }),
    });
  }
}
