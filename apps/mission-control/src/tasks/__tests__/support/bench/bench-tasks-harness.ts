import type {
  TaskResult,
  TaskUpdate,
} from '@good-ground-collective/agentic-communication-standards';
import type { InjectOptions } from 'fastify';
import { z } from 'zod';

import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { BenchTaskEnvelopes } from '#src/tasks/__tests__/support/bench/bench-task-envelopes.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { BenchTaskRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-routes.ts';
import { LeasedBenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { TaskQuestionCloser } from '#src/tasks/services/task-question-closer/task-question-closer.ts';
import {
  EndingTaskSweep,
  type TaskSweep,
} from '#src/tasks/services/task-sweep/task-sweep.ts';

const bodySchema = z.union([z.record(z.string(), z.json()), z.null()]);

const benchTasksHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  world: z.instanceof(InMemoryTaskWorld),
  questions: z.instanceof(RecordedSessionQuestions),
  sweep: z.custom<TaskSweep>(),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
  ownerUserId: z.string().min(1),
});

export interface BenchTasksResponse {
  statusCode: number;
  body: z.infer<typeof bodySchema>;
}

/** A paired bench: its account id, which names it in every task route, and the `Authorization` header its key sends. */
export interface PairedBench {
  principalId: string;
  authorization: string;
}

/** Mission Control's bench task routes over in-memory tasks, a signed-in owner, benches paired with or without `bench:tasks`, and a record of the questions closed when a task ends. */
export class BenchTasksHarness {
  readonly accounts: ServiceAccountHarness;
  readonly world: InMemoryTaskWorld;
  readonly questions: RecordedSessionQuestions;
  readonly sweep: TaskSweep;
  readonly app: ZodFastifyInstance;
  readonly cookie: string;
  readonly ownerUserId: string;

  private constructor(props: z.input<typeof benchTasksHarnessPropsSchema>) {
    const parsed = benchTasksHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.world = parsed.world;
    this.questions = parsed.questions;
    this.sweep = parsed.sweep;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
    this.ownerUserId = parsed.ownerUserId;
  }

  /** Pairs a bench of the owner's, with `bench:tasks` when `tasks` is set. */
  async pair(props: { name: string; tasks: boolean }): Promise<PairedBench> {
    const created = await this.accounts.createAccount({
      cookie: this.cookie,
      account: {
        kind: 'bench',
        name: props.name,
        benchId: props.name,
        description: 'A desk',
        scopes: ['telemetry:write'],
      },
    });
    const principalId = created.serviceAccount.id;
    this.world.addBench({
      benchId: principalId,
      ownerUserId: this.ownerUserId,
    });

    await this.accounts.repository.updateScopes({
      id: principalId,
      scopes: apiKeyScopes.forPairedBench({
        harnessUpdate: false,
        tasks: props.tasks,
      }),
    });
    const reissued = await this.accounts.auth.serviceAccounts.issueKey({
      context: await this.accounts.auth.identity.auth.$context,
      ownerUserId: this.ownerUserId,
      input: { serviceAccountId: principalId },
    });
    return { principalId, authorization: `Bearer ${reissued.secret}` };
  }

  /** The owner queues a question to the bench. */
  async queued(props: { bench: PairedBench; queuedAt?: Date }): Promise<Task> {
    return TaskQueueing.queue(this.world, {
      benchId: props.bench.principalId,
      ownerUserId: this.ownerUserId,
      queuedAt: props.queuedAt ?? new Date(),
    });
  }

  /** The bench claims a task it was queued, answering the claim id. */
  async claimed(props: { bench: PairedBench; task?: Task }): Promise<{
    task: Task;
    claimId: string;
  }> {
    const task = props.task ?? (await this.queued({ bench: props.bench }));
    const response = await this.claim({ bench: props.bench, taskId: task.id });
    const payload = z
      .object({ payload: z.object({ claimId: z.string() }) })
      .parse(response.body).payload;
    return { task, claimId: payload.claimId };
  }

  async offers(props: {
    bench: PairedBench;
    benchId?: string;
    headers?: Record<string, string>;
  }): Promise<BenchTasksResponse> {
    return this.send({
      method: 'GET',
      url: `/api/benches/${props.benchId ?? props.bench.principalId}/tasks`,
      headers: props.headers ?? { authorization: props.bench.authorization },
    });
  }

  async claim(props: {
    bench: PairedBench;
    taskId: string;
    benchId?: string;
    headers?: Record<string, string>;
  }): Promise<BenchTasksResponse> {
    return this.post({ ...props, action: 'claim', body: {} });
  }

  async lease(props: {
    bench: PairedBench;
    taskId: string;
    claimId: string;
    benchId?: string;
    headers?: Record<string, string>;
  }): Promise<BenchTasksResponse> {
    return this.post({
      ...props,
      action: 'lease',
      body: { claimId: props.claimId },
    });
  }

  /** The bench posts a `task.update` for the task. */
  async update(props: {
    bench: PairedBench;
    taskId: string;
    claimId: string;
    payload?: Partial<TaskUpdate['payload']>;
    headers?: Record<string, string>;
    benchId?: string;
  }): Promise<BenchTasksResponse> {
    return this.post({
      ...props,
      action: 'updates',
      body: BenchTaskEnvelopes.update({
        taskId: props.taskId,
        claimId: props.claimId,
        state: 'running',
        ...props.payload,
      }),
    });
  }

  /** The bench posts a `task.result` for the task, `done` unless `payload` says otherwise. */
  async result(props: {
    bench: PairedBench;
    taskId: string;
    claimId: string;
    payload?: Partial<TaskResult['payload']>;
    headers?: Record<string, string>;
    benchId?: string;
  }): Promise<BenchTasksResponse> {
    return this.post({
      ...props,
      action: 'result',
      body: BenchTaskEnvelopes.result({
        taskId: props.taskId,
        claimId: props.claimId,
        outcome: 'done',
        startedAt: '2026-03-01T10:00:00.000Z',
        endedAt: '2026-03-01T10:05:00.000Z',
        ...props.payload,
      }),
    });
  }

  /** The status each route answers when called as `props`, for a task queued to `bench`. */
  async statusesOfEveryRoute(props: {
    bench: PairedBench;
    benchId?: string;
    headers?: Record<string, string>;
  }): Promise<
    Record<'offers' | 'claim' | 'lease' | 'updates' | 'result', number>
  > {
    const task = await this.queued({ bench: props.bench });
    const as = { ...props, taskId: task.id, claimId: crypto.randomUUID() };
    return {
      offers: (await this.offers(as)).statusCode,
      claim: (await this.claim(as)).statusCode,
      lease: (await this.lease(as)).statusCode,
      updates: (await this.update(as)).statusCode,
      result: (await this.result(as)).statusCode,
    };
  }

  async stored(taskId: string): Promise<Task> {
    const task = await this.world.tasks.find(this.ownerUserId, taskId);
    if (task === null) {
      throw new TypeError(`No task ${taskId} is stored`);
    }
    return task;
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  private async post(props: {
    bench: PairedBench;
    taskId: string;
    action: string;
    body: unknown;
    benchId?: string;
    headers?: Record<string, string>;
  }): Promise<BenchTasksResponse> {
    const benchId = props.benchId ?? props.bench.principalId;
    return this.send({
      method: 'POST',
      url: `/api/benches/${benchId}/tasks/${props.taskId}/${props.action}`,
      headers: props.headers ?? { authorization: props.bench.authorization },
      body: props.body,
    });
  }

  private async send(props: {
    method: 'GET' | 'POST';
    url: string;
    headers: Record<string, string>;
    body?: unknown;
  }): Promise<BenchTasksResponse> {
    const headers = { ...props.headers };
    const options: InjectOptions = {
      method: props.method,
      url: props.url,
      headers,
    };
    if (props.body !== undefined) {
      headers['content-type'] = 'application/json';
      options.payload = JSON.stringify(props.body);
    }

    const response = await this.app.inject(options);

    return {
      statusCode: response.statusCode,
      body: response.body === '' ? null : bodySchema.parse(response.json()),
    };
  }

  static async start(): Promise<BenchTasksHarness> {
    const accounts = new ServiceAccountHarness();
    const world = new InMemoryTaskWorld();
    const questions = new RecordedSessionQuestions();
    const changes = new ListenedTaskChanges();
    changes.listen(new TaskQuestionCloser({ questions }));
    const { threads, tasks } = world;
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });
    const routes = new BenchTaskRoutes({
      authentication: accounts.auth.agentAuthentication,
      queue: new LeasedBenchTaskQueue({
        tasks,
        benchSettings: world.benchSettings,
        announcements,
      }),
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
            routes.register(scope);
          },
        },
      ],
    }).build();
    const cookie = await accounts.signIn();
    return new BenchTasksHarness({
      accounts,
      world,
      questions,
      sweep: new EndingTaskSweep({
        tasks,
        principals: accounts.repository,
        announcements,
      }),
      app,
      cookie,
      ownerUserId: accounts.personIdOf({ email: 'ada@example.com' }),
    });
  }
}
