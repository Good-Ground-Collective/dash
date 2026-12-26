import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import type { BenchInfoPayload } from '#src/benches/contracts/bench-state.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskFinishProps } from '#src/tasks/contracts/task-operations.ts';
import { createdTaskSchema } from '#src/tasks/contracts/task-routes.ts';
import { InMemoryTaskAgents } from '#src/tasks/__tests__/support/agents/in-memory-task-agents.ts';
import { MissionModuleWiring } from '#src/tasks/__tests__/support/missions/mission-module-wiring.ts';
import { TasksModuleWiring } from '#src/tasks/__tests__/support/services/tasks-module-wiring.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { taskImageStoredSchema } from '#src/tasks/images/contracts/task-image-routes.ts';
import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { InMemoryTaskImageServices } from '#src/tasks/__tests__/support/images/in-memory-task-image-services.ts';
import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The status code and JSON body of an answer from Mission Control; `body` is `null` when it had none. */
export interface TasksHttpAnswer {
  statusCode: number;
  body: unknown;
}

const tasksHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  world: z.instanceof(InMemoryTaskWorld),
  agents: z.instanceof(InMemoryTaskAgents),
  images: z.instanceof(InMemoryTaskImageServices),
  records: z.instanceof(InMemoryBenchRecords),
  questions: z.instanceof(InMemoryAgentQuestions),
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
  readonly agents: InMemoryTaskAgents;
  /** The image services, and the object store that keeps the bytes; the store is absent when artifact storage is not configured. */
  readonly images: InMemoryTaskImageServices;
  readonly records: InMemoryBenchRecords;
  /** The questions agents asked, as the chat view reads them. */
  readonly questions: InMemoryAgentQuestions;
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
    this.agents = parsed.agents;
    this.images = parsed.images;
    this.records = parsed.records;
    this.questions = parsed.questions;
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
      workspaceId: foundingWorkspaceId,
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

  /** Records that the bench's daemon reported just now and can run chats. */
  async reportChat(benchPrincipalId: string): Promise<void> {
    await this.report({
      benchPrincipalId,
      payload: { tasks: { ready: true, chat: true } },
    });
  }

  async request(props: {
    method: 'GET' | 'PUT' | 'POST' | 'PATCH';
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

  /** Sends `body` as the image `sha256` of the task, the image's own digest unless said otherwise, as `cookie`, the owner unless said otherwise. */
  async putImage(props: {
    taskId: string;
    body: Buffer;
    sha256?: string;
    contentType?: string;
    cookie?: string | null | undefined;
  }): Promise<TasksHttpAnswer> {
    const cookie = props.cookie === undefined ? this.cookie : props.cookie;
    const sha256 = props.sha256 ?? TaskImageFixtures.sha256(props.body);
    const response = await this.app.inject({
      method: 'PUT',
      url: `/api/tasks/${props.taskId}/images/${sha256}`,
      headers: {
        origin: harnessWebOrigin,
        cookie: cookie ?? '',
        'content-type': props.contentType ?? 'image/png',
      },
      payload: props.body,
    });

    return {
      statusCode: response.statusCode,
      body: response.body === '' ? null : response.json(),
    };
  }

  /** The owner uploads a PNG of `shade` for the task and answers the image's id. */
  async uploadedImage(props: {
    taskId: string;
    shade?: number;
  }): Promise<string> {
    const answer = await this.putImage({
      taskId: props.taskId,
      body: await TaskImageFixtures.png(props.shade ?? 0),
    });
    return taskImageStoredSchema.parse(answer.body).id;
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
    return this.world.tasks.find({ workspaceId: foundingWorkspaceId, taskId });
  }

  eventsOf(type: string): LiveEvent[] {
    return this.published.filter((event) => event.type === type);
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  /** Starts Mission Control with artifact storage configured unless `imagesConfigured` is false. */
  static async start(
    props: { imagesConfigured?: boolean } = {},
  ): Promise<TasksHarness> {
    const accounts = new ServiceAccountHarness();
    const benchOwners = new Map<string, string>();
    const people = new Map<string, string>();
    const world = new InMemoryTaskWorld({ benchOwners, people, ...accounts });
    const records = new InMemoryBenchRecords();
    const questions = new InMemoryAgentQuestions();
    const agents = new InMemoryTaskAgents();
    const published: LiveEvent[] = [];
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => published.push(event));

    const images = new InMemoryTaskImageServices({
      world,
      configured: props.imagesConfigured ?? true,
    });
    const parts = {
      accounts,
      world,
      images,
      records,
      questions,
      liveEvents,
      agents,
    };
    const tasksModule = TasksModuleWiring.over(parts);
    const { changes } = tasksModule;

    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        accounts.auth,
        tasksModule,
        MissionModuleWiring.over({ ...parts, changes }),
      ],
    }).build();
    return new TasksHarness({
      accounts,
      world,
      agents,
      images,
      records,
      questions,
      benchOwners,
      published,
      liveEvents,
      app,
      ...(await HarnessPeople.signIn({ accounts, people })),
    });
  }
}
