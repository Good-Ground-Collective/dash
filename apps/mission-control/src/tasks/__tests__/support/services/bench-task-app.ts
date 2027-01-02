import type { AgentRunCredentialIssuerWorld } from '#src/agent-profiles/__tests__/support/run-credential-issuer/agent-run-credential-issuer-world.ts';
import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BenchTaskRoutesWiring } from '#src/tasks/__tests__/support/services/bench-task-routes-wiring.ts';
import type { InMemoryTaskImageServices } from '#src/tasks/__tests__/support/images/in-memory-task-image-services.ts';
import type { InMemoryJiraRuns } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-runs.ts';
import type { StarterGithub } from '#src/tasks/__tests__/support/run-credential-release/starter-github.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { TaskQuestionCloser } from '#src/tasks/services/task-question-closer/task-question-closer.ts';
import {
  EndingTaskSweep,
  type TaskSweep,
} from '#src/tasks/services/task-sweep/task-sweep.ts';

/** What the bench task harness stands on: the app with its routes, the owner signed in, and what the routes recorded. */
export interface BenchTaskAppParts {
  accounts: ServiceAccountHarness;
  world: InMemoryTaskWorld;
  images: InMemoryTaskImageServices;
  agentRuns: AgentRunCredentialIssuerWorld;
  github: StarterGithub;
  jira: InMemoryJiraRuns;
  records: InMemoryBenchRecords;
  published: LiveEvent[];
  questions: RecordedSessionQuestions;
  sweep: TaskSweep;
  app: ZodFastifyInstance;
  cookie: string;
  ownerUserId: string;
}

/** Mission Control's bench task routes over in-memory tasks, a signed-in owner and a record of what they published. */
export class BenchTaskApp {
  static async launch(): Promise<BenchTaskAppParts> {
    const accounts = new ServiceAccountHarness();
    const world = new InMemoryTaskWorld({ workspaces: accounts.workspaces });
    const questions = new RecordedSessionQuestions();
    const records = new InMemoryBenchRecords();
    const published: LiveEvent[] = [];
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => published.push(event));
    const changes = new ListenedTaskChanges();
    changes.listen(
      new TaskQuestionCloser({ questions, principals: accounts.repository }),
    );
    const announcements = new ThreadedTaskAnnouncements({ ...world, changes });
    const wiring = new BenchTaskRoutesWiring({
      accounts,
      world,
      records,
      liveEvents,
      announcements,
    });

    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(harnessWebOrigin),
        accounts.auth,
        {
          plugin: async (scope) => {
            wiring.routes.register(scope);
            wiring.chatRoutes.register(scope);
            wiring.imageRoutes.register(scope);
            wiring.credentialRoutes.register(scope);
          },
        },
      ],
    }).build();

    return {
      accounts,
      world,
      images: wiring.images,
      agentRuns: wiring.agentRuns,
      github: wiring.github,
      jira: wiring.jira,
      records,
      published,
      questions,
      sweep: BenchTaskApp.sweepOver({ world, accounts, announcements }),
      app,
      cookie: await accounts.signIn(),
      ownerUserId: accounts.personIdOf({ email: 'ada@example.com' }),
    };
  }

  private static sweepOver(props: {
    world: InMemoryTaskWorld;
    accounts: ServiceAccountHarness;
    announcements: ThreadedTaskAnnouncements;
  }): TaskSweep {
    const { world, accounts, announcements } = props;
    return new EndingTaskSweep({
      messages: world.chatMessages,
      tasks: world.tasks,
      chatTasks: world.chatTasks,
      principals: accounts.repository,
      announcements,
    });
  }
}
