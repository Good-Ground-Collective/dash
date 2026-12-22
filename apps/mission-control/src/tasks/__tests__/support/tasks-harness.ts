import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { InMemoryBenchConfigs } from '#src/benches/__tests__/support/in-memory-bench-configs.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import type { BenchInfoPayload } from '#src/benches/contracts/bench-state.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskFinishProps } from '#src/tasks/contracts/task-operations.ts';
import { createdTaskSchema } from '#src/tasks/contracts/task-routes.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { InMemoryObjectiveLinks } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TasksModule } from '#src/tasks/module.ts';
import { LeasedBenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { StoredOwnedTaskSettings } from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { RepositoryOwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { OwnerTaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { OwnedTaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import { EndingTaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';

/** The status code and JSON body of an answer from Mission Control; `body` is `null` when it had none. */
export interface TasksHttpAnswer {
  statusCode: number;
  body: unknown;
}

const tasksHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  world: z.instanceof(InMemoryTaskWorld),
  records: z.instanceof(InMemoryBenchRecords),
  benchOwners: z.custom<Map<string, string>>((value) => value instanceof Map),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  liveEvents: z.instanceof(InProcessLiveEvents),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
  otherCookie: z.string().min(1),
});

/** Mission Control with auth and the tasks module over in-memory records, a signed-in owner (Ada), a second person (Grace), and the live events published. */
export class TasksHarness {
  readonly accounts: ServiceAccountHarness;
  readonly world: InMemoryTaskWorld;
  readonly records: InMemoryBenchRecords;
  readonly published: LiveEvent[];
  readonly liveEvents: InProcessLiveEvents;
  readonly app: ZodFastifyInstance;
  readonly cookie: string;
  readonly otherCookie: string;
  private readonly benchOwners: Map<string, string>;

  private constructor(props: z.input<typeof tasksHarnessPropsSchema>) {
    const parsed = tasksHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.world = parsed.world;
    this.records = parsed.records;
    this.benchOwners = parsed.benchOwners;
    this.published = parsed.published;
    this.liveEvents = parsed.liveEvents;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
    this.otherCookie = parsed.otherCookie;
  }

  ownerId(): string {
    return this.accounts.personIdOf({ email: 'ada@example.com' });
  }

  otherId(): string {
    return this.accounts.personIdOf({ email: 'grace@example.com' });
  }

  /** Pairs a bench named `benchId` for the person whose cookie it is, with the task permission unless `tasks` is false, and answers the bench's id. */
  async pairBench(props: {
    benchId: string;
    tasks?: boolean;
    cookie?: string;
  }): Promise<string> {
    const cookie = props.cookie ?? this.cookie;
    const created = await this.accounts.createAccount({
      cookie,
      account: {
        kind: 'bench',
        name: props.benchId,
        benchId: props.benchId,
        description: 'A bench',
        scopes: ['telemetry:write'],
      },
    });
    const id = created.serviceAccount.id;
    await this.accounts.repository.updateScopes({
      id,
      scopes: apiKeyScopes.forPairedBench({
        harnessUpdate: false,
        tasks: props.tasks ?? true,
      }),
    });
    this.records.addBench({
      principalId: id,
      benchId: props.benchId,
      name: props.benchId,
    });
    this.benchOwners.set(
      id,
      cookie === this.otherCookie ? this.otherId() : this.ownerId(),
    );
    return id;
  }

  /** Records that the bench reported just now, with `payload` laid over a usual description. */
  async report(props: {
    benchPrincipalId: string;
    payload?: Partial<BenchInfoPayload>;
  }): Promise<void> {
    await this.records.update({
      principalId: props.benchPrincipalId,
      reportedAt: new Date(),
      change: {
        info: { ...BenchFixtures.info().payload, ...props.payload },
      },
    });
  }

  async request(props: {
    method: 'GET' | 'PUT' | 'POST';
    url: string;
    payload?: object;
    cookie?: string | null | undefined;
  }): Promise<TasksHttpAnswer> {
    const cookie = props.cookie === undefined ? this.cookie : props.cookie;
    const response = await this.app.inject({
      method: props.method,
      url: props.url,
      headers: { origin: harnessWebOrigin, cookie: cookie ?? '' },
      payload: props.payload ?? '',
    });
    return {
      statusCode: response.statusCode,
      body: response.body === '' ? null : response.json(),
    };
  }

  /** Asks as `cookie`, the owner unless said otherwise, to start a task. */
  async createTask(props: {
    question: string;
    benchId?: string;
    objectiveId?: string;
    cookie?: string | null | undefined;
  }): Promise<TasksHttpAnswer> {
    const { cookie, ...payload } = props;
    return this.request({
      method: 'POST',
      url: '/api/tasks',
      payload,
      cookie,
    });
  }

  /** Starts a task of the owner's on `benchId` and answers the thread and task that came of it. */
  async startedTask(props: {
    question: string;
    benchId: string;
  }): Promise<{ threadId: string; taskId: string }> {
    const answer = await this.createTask(props);
    const created = createdTaskSchema.parse(answer.body);
    return { threadId: created.thread.id, taskId: created.task.id };
  }

  /** The bench takes the owner's task and ends it `done`, with the answer document `artifact` when given. */
  async finishTask(props: {
    taskId: string;
    benchId: string;
    artifact?: { id: string; version: number };
  }): Promise<void> {
    const now = new Date();
    const claimed = await this.world.tasks.claim({
      benchId: props.benchId,
      taskId: props.taskId,
      now,
    });
    if (claimed.kind !== 'claimed' || claimed.task.claimId === null) {
      throw new TypeError(`The claim came to ${claimed.kind}`);
    }
    const ended: TaskFinishProps = {
      benchId: props.benchId,
      taskId: props.taskId,
      claimId: claimed.task.claimId,
      outcome: 'done',
      answer: 'An answer.',
      now,
    };
    if (props.artifact !== undefined) {
      ended.artifact = props.artifact;
    }
    await this.world.tasks.finish(ended);
  }

  /** The id of the task a `POST /api/tasks` answered with. */
  createdTaskId(answer: TasksHttpAnswer): string {
    return createdTaskSchema.parse(answer.body).task.id;
  }

  /** The owner's stored task, as the database holds it. */
  async storedTask(taskId: string): Promise<Task | null> {
    return this.world.tasks.find(this.ownerId(), taskId);
  }

  eventsOf(type: string): LiveEvent[] {
    return this.published.filter((event) => event.type === type);
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<TasksHarness> {
    const accounts = new ServiceAccountHarness();
    const benchOwners = new Map<string, string>();
    const world = new InMemoryTaskWorld({ benchOwners });
    const records = new InMemoryBenchRecords();
    const published: LiveEvent[] = [];
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => published.push(event));

    const { threads, tasks } = world;
    const changes = new ListenedTaskChanges();
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });
    const tasksModule = new TasksModule({
      authentication: accounts.auth.agentAuthentication,
      settings: TasksHarness.settingsOf({ accounts, world }),
      queue: TasksHarness.queueOf({ accounts, world, announcements }),
      benchQueue: new LeasedBenchTaskQueue({
        tasks,
        benchSettings: world.benchSettings,
        announcements,
      }),
      sweep: new EndingTaskSweep({
        tasks,
        principals: accounts.repository,
        announcements,
      }),
      changes,
      threads: new RepositoryOwnedTaskThreads({ threads, tasks }),
      benchPicker: new OwnerTaskBenchPicker({
        principals: accounts.repository,
        states: records,
        configs: new InMemoryBenchConfigs(),
      }),
      identity: accounts.auth.identity,
      liveEvents,
    });

    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [accounts.auth, tasksModule],
    }).build();
    return new TasksHarness({
      accounts,
      world,
      records,
      benchOwners,
      published,
      liveEvents,
      app,
      cookie: await accounts.signIn(),
      otherCookie: await accounts.signIn({ email: 'grace@example.com' }),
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
  }): OwnedTaskQueue {
    const { accounts, announcements } = props;
    return new OwnedTaskQueue({
      benches: new PrincipalOwnedTaskBenches({
        principals: accounts.repository,
        settings: props.world.settings,
      }),
      threads: props.world.threads,
      tasks: props.world.tasks,
      settings: props.world.settings,
      announcements,
      objectives: new StoredObjectiveLinks({
        objectives: new InMemoryObjectiveLinks({
          visibleTo: () => accounts.personIdOf({ email: 'ada@example.com' }),
        }),
      }),
    });
  }
}
