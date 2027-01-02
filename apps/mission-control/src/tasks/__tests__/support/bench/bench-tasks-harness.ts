import type {
  TaskResult,
  TaskUpdate,
} from '@good-ground-collective/agentic-communication-standards';
import type { InjectOptions } from 'fastify';
import { z } from 'zod';

import type { AgentRunCredentialIssuerWorld } from '#src/agent-profiles/__tests__/support/run-credential-issuer/agent-run-credential-issuer-world.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { InMemoryJiraRuns } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-runs.ts';
import type { StarterGithub } from '#src/tasks/__tests__/support/run-credential-release/starter-github.ts';
import { BenchTaskApp } from '#src/tasks/__tests__/support/services/bench-task-app.ts';
import { BenchChatHarness } from '#src/tasks/__tests__/support/chat/bench-chat-harness.ts';
import { BenchTaskEnvelopes } from '#src/tasks/__tests__/support/bench/bench-task-envelopes.ts';
import type { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { InMemoryTaskImageServices } from '#src/tasks/__tests__/support/images/in-memory-task-image-services.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { TaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const bodySchema = z.union([z.record(z.string(), z.json()), z.null()]);

const benchTasksHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  world: z.instanceof(InMemoryTaskWorld),
  images: z.instanceof(InMemoryTaskImageServices),
  records: z.instanceof(InMemoryBenchRecords),
  agentRuns: z.custom<AgentRunCredentialIssuerWorld>(),
  github: z.custom<StarterGithub>(),
  jira: z.custom<InMemoryJiraRuns>(),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  questions: z.custom<RecordedSessionQuestions>(),
  sweep: z.custom<TaskSweep>(),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
  ownerUserId: z.string().min(1),
});

export interface BenchTasksResponse {
  statusCode: number;
  body: z.infer<typeof bodySchema>;
}

/** A paired bench: its account id, which names it in the task routes unless a call gives `benchId`, and the `Authorization` header its key sends. */
export interface PairedBench {
  principalId: string;
  authorization: string;
}

/** Mission Control's bench task routes over in-memory tasks, a signed-in owner, benches paired with or without `bench:tasks`, and a record of the questions closed when a task ends. */
export class BenchTasksHarness {
  readonly accounts: ServiceAccountHarness;
  readonly world: InMemoryTaskWorld;
  /** The images the owner sends, and the object store that keeps them. */
  readonly images: InMemoryTaskImageServices;
  readonly records: InMemoryBenchRecords;
  readonly agentRuns: AgentRunCredentialIssuerWorld;
  readonly github: StarterGithub;
  readonly jira: InMemoryJiraRuns;
  /** The live events the routes published, in order. */
  readonly published: LiveEvent[];
  readonly questions: RecordedSessionQuestions;
  readonly sweep: TaskSweep;
  readonly app: ZodFastifyInstance;
  readonly cookie: string;
  readonly ownerUserId: string;
  readonly chat: BenchChatHarness;
  /** Who a task's live events are addressed to. */
  readonly workspaceAudience = {
    kind: 'workspace',
    workspaceId: foundingWorkspaceId,
  } as const;

  private constructor(props: z.input<typeof benchTasksHarnessPropsSchema>) {
    const parsed = benchTasksHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.world = parsed.world;
    this.images = parsed.images;
    this.records = parsed.records;
    this.agentRuns = parsed.agentRuns;
    this.github = parsed.github;
    this.jira = parsed.jira;
    this.published = parsed.published;
    this.questions = parsed.questions;
    this.sweep = parsed.sweep;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
    this.ownerUserId = parsed.ownerUserId;
    this.chat = new BenchChatHarness({ harness: this });
  }

  /** Pairs a bench of the owner's, with `bench:tasks` when `tasks` is set, whose daemon reports personal work. */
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
    this.records.addBench({
      principalId,
      workspaceId: foundingWorkspaceId,
      benchId: props.name,
      name: props.name,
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
      workspaceId: foundingWorkspaceId,
      input: { serviceAccountId: principalId },
    });
    await this.records.update({
      principalId,
      reportedAt: new Date(),
      change: {
        info: {
          ...BenchFixtures.info().payload,
          tasks: { ready: true, personal: true },
        },
      },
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
    const task = await this.world.tasks.find({
      workspaceId: foundingWorkspaceId,
      taskId: taskId,
    });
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
    const parts = await BenchTaskApp.launch();
    await parts.world.claudeTokens.holdOwnTokens([parts.ownerUserId]);

    return new BenchTasksHarness(parts);
  }
}
