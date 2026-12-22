import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  type StubBench,
  StubTaskBenches,
  studioMacId,
} from '#support/tasks/stub-task-benches.ts';
import {
  type StubTask,
  type StubTaskState,
  StubTaskThreads,
  type StubThread,
} from '#support/tasks/stub-task-threads.ts';

interface TasksAnswer {
  status: number;
  body: object | null;
}

const questionBodySchema = z.object({
  question: z.string(),
  benchId: z.string().optional(),
});

const settingsBodySchema = z.object({ defaultBenchId: z.string().nullable() });

const stateSchema = z.enum([
  'queued',
  'running',
  'waiting_on_you',
  'done',
  'failed',
  'cancelled',
]);

const taskPath = /^\/api\/tasks\/(?<id>[\w-]+)\/(?<action>cancel|retry)$/u;
const threadPath =
  /^\/api\/tasks\/threads\/(?<id>[\w-]+)(?:\/(?<action>follow-ups|answered))?$/u;

/**
 * Mission Control's owner task routes (`/api/tasks`) for the e2e tests' one person, in memory,
 * with the same refusals: 422 `TASK_NO_BENCH` and `TASK_BENCH_NOT_PAIRED`, 404 and 409. It starts
 * with three threads: an open one on Studio Mac whose second task waits on the person, an answered
 * one whose done task has no answer document yet, and an open one queued on Attic, which is
 * offline. The default bench is Studio Mac. Controls: `POST /api/tasks/__stub/advance-latest?state=`
 * moves the newest task to a state and publishes `task.updated` and `task.thread-updated`,
 * `POST /api/tasks/__stub/default-bench?benchId=` sets the default bench (none without a value), `PUT /api/tasks/settings` saves it
 * with the same 404 (not theirs) and 422 `TASK_BENCH_NOT_PAIRED`, and `GET /api/tasks/__stub/created` counts the tasks started through `POST /api/tasks`.
 */
export class TasksStub {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private threads: StubThread[] = [];
  private tasks: StubTask[] = [];
  private benches: StubBench[] = [];
  private defaultBenchId: string | null = studioMacId;
  private created = 0;
  private clock = 0;

  constructor(props: {
    publish: (frame: { type: string; data: object }) => void;
  }) {
    this.publish = props.publish;
    this.reset();
  }

  reset(): void {
    const seeded = StubTaskThreads.seed();
    this.threads = seeded.threads;
    this.tasks = seeded.tasks;
    this.benches = StubTaskBenches.seed();
    this.defaultBenchId = studioMacId;
    this.created = 0;
    this.clock = 0;
  }

  serve(props: {
    method: string;
    pathname: string;
    query: URLSearchParams;
    body: string;
    signedIn: boolean;
  }): TasksAnswer {
    const { method, pathname, query } = props;
    if (pathname.startsWith('/api/tasks/__stub/')) {
      return this.control({ pathname, query });
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (method === 'GET') return this.read({ pathname, query });
    if (method === 'PUT' && pathname === '/api/tasks/settings') {
      return this.saveSettings(props.body);
    }
    if (pathname === '/api/tasks') return this.start(props.body);
    const thread = threadPath.exec(pathname)?.groups;
    if (thread !== undefined) {
      return this.changeThread({ ...thread, body: props.body });
    }
    const task = taskPath.exec(pathname)?.groups;
    return task === undefined ? this.notFound() : this.changeTask(task);
  }

  private read(props: {
    pathname: string;
    query: URLSearchParams;
  }): TasksAnswer {
    const { pathname, query } = props;
    if (pathname === '/api/tasks/benches') {
      return { status: 200, body: { benches: this.benches } };
    }
    if (pathname === '/api/tasks/settings') {
      return { status: 200, body: { defaultBenchId: this.defaultBenchId } };
    }
    if (pathname === '/api/tasks/threads') {
      const status = query.get('status');
      const threads = [...this.threads]
        .filter((thread) => status === null || thread.status === status)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((thread) => ({
          ...thread,
          latestTask: this.tasksOf(thread.id).at(-1) ?? null,
        }));
      return { status: 200, body: { threads } };
    }
    const thread = this.threadAt(threadPath.exec(pathname)?.groups?.['id']);
    if (thread === undefined) return this.notFound();
    return {
      status: 200,
      body: { thread, tasks: this.tasksOf(thread.id) },
    };
  }

  private saveSettings(body: string): TasksAnswer {
    const parsed = settingsBodySchema.safeParse(JSON.parse(body || '{}'));
    if (!parsed.success) return { status: 400, body: { code: 'VALIDATION' } };

    const { defaultBenchId } = parsed.data;
    const bench = this.benches.find((one) => one.benchId === defaultBenchId);

    if (defaultBenchId !== null && bench === undefined) {
      return { status: 404, body: { code: 'BENCH_NOT_FOUND' } };
    }

    if (bench?.allowed === false) {
      return { status: 422, body: { code: 'TASK_BENCH_NOT_PAIRED' } };
    }

    this.defaultBenchId = defaultBenchId;
    return { status: 200, body: { defaultBenchId } };
  }

  private start(body: string): TasksAnswer {
    const refused = this.refuse(body);
    if (!('benchName' in refused)) return refused;
    const now = this.tick();
    const thread: StubThread = {
      id: randomUUID(),
      title: refused.question.slice(0, 200),
      status: 'open',
      createdAt: now,
      updatedAt: now,
      answeredAt: null,
    };
    this.threads.push(thread);
    this.created += 1;
    const task = this.queue({ thread, ...refused });
    return { status: 201, body: { thread, task } };
  }

  private changeThread(props: {
    id?: string;
    action?: string;
    body: string;
  }): TasksAnswer {
    const thread = this.threadAt(props.id);
    if (thread === undefined) return this.notFound();
    if (props.action === 'answered') {
      thread.status = 'answered';
      thread.answeredAt = this.tick();
      thread.updatedAt = thread.answeredAt;
      this.announceThread(thread);
      return { status: 200, body: thread };
    }
    const refused = this.refuse(props.body);
    if (!('benchName' in refused)) return refused;
    thread.status = 'open';
    thread.answeredAt = null;
    const task = this.queue({ thread, ...refused });
    return { status: 201, body: task };
  }

  private changeTask(props: { id?: string; action?: string }): TasksAnswer {
    const task = this.tasks.find(({ id }) => id === props.id);
    const thread = this.threadAt(task?.threadId);
    if (task === undefined || thread === undefined) return this.notFound();
    if (props.action === 'retry') {
      if (task.state !== 'failed' && task.state !== 'cancelled') {
        return { status: 409, body: { code: 'TASK_NOT_RETRYABLE' } };
      }
      const bench = this.benches.find(
        ({ benchId }) => benchId === task.benchId,
      );
      const retried = this.queue({
        thread,
        question: task.question,
        benchId: task.benchId,
        benchName: bench?.name ?? task.benchName,
      });
      return { status: 201, body: retried };
    }
    if (['done', 'failed', 'cancelled'].includes(task.state)) {
      return { status: 409, body: { code: 'TASK_ALREADY_ENDED' } };
    }
    if (task.state === 'queued') {
      this.moveTo({ task, state: 'cancelled' });
    } else {
      task.cancelRequestedAt = this.tick();
      this.announce(task);
    }
    return { status: 200, body: task };
  }

  private control(props: {
    pathname: string;
    query: URLSearchParams;
  }): TasksAnswer {
    if (props.pathname.endsWith('/default-bench')) {
      this.defaultBenchId = props.query.get('benchId');
      return { status: 204, body: null };
    }
    if (props.pathname.endsWith('/created')) {
      return { status: 200, body: { count: this.created } };
    }
    const state = stateSchema.safeParse(props.query.get('state'));
    const latest = this.tasks.at(-1);
    if (!state.success || latest === undefined) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    this.moveTo({
      task: latest,
      state: state.data,
      failureReason: props.query.get('failureReason'),
    });
    return { status: 204, body: null };
  }

  private refuse(
    body: string,
  ): TasksAnswer | { question: string; benchId: string; benchName: string } {
    const parsed = questionBodySchema.safeParse(JSON.parse(body || '{}'));
    const question = parsed.success ? parsed.data.question.trim() : '';
    if (question === '' || question.length > 4000) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    const benchId = parsed.data?.benchId ?? this.defaultBenchId;
    if (benchId === null || benchId === undefined) {
      return { status: 422, body: { code: 'TASK_NO_BENCH' } };
    }
    const bench = this.benches.find(
      (candidate) => candidate.benchId === benchId,
    );
    if (bench === undefined) return this.notFound();
    if (!bench.allowed) {
      return { status: 422, body: { code: 'TASK_BENCH_NOT_PAIRED' } };
    }
    return { question, benchId, benchName: bench.name };
  }

  private queue(props: {
    thread: StubThread;
    question: string;
    benchId: string;
    benchName: string;
  }): StubTask {
    const now = this.tick();
    const task = StubTaskThreads.queued({ ...props, queuedAt: now });
    this.tasks.push(task);
    props.thread.updatedAt = now;
    this.announce(task);
    return task;
  }

  private moveTo(props: {
    task: StubTask;
    state: StubTaskState;
    failureReason?: string | null;
  }): void {
    const { task, state } = props;
    const now = this.tick();
    task.state = state;
    task.startedAt = ['queued', 'cancelled'].includes(state)
      ? task.startedAt
      : (task.startedAt ?? now);
    task.endedAt = ['done', 'failed', 'cancelled'].includes(state) ? now : null;
    task.failureReason =
      state === 'failed' ? (props.failureReason ?? null) : null;
    task.resultArtifactId = state === 'done' ? `artifact-${task.id}` : null;
    const thread = this.threadAt(task.threadId);
    if (thread !== undefined) thread.updatedAt = now;
    this.announce(task);
  }

  private announce(task: StubTask): void {
    this.publish({
      type: 'task.updated',
      data: { taskId: task.id, threadId: task.threadId, state: task.state },
    });
    const thread = this.threadAt(task.threadId);
    if (thread !== undefined) this.announceThread(thread);
  }

  private announceThread(thread: StubThread): void {
    this.publish({
      type: 'task.thread-updated',
      data: { threadId: thread.id, status: thread.status, objectiveId: null },
    });
  }

  private tasksOf(threadId: string): StubTask[] {
    return this.tasks.filter((task) => task.threadId === threadId);
  }

  private threadAt(id: string | undefined): StubThread | undefined {
    return this.threads.find((thread) => thread.id === id);
  }

  private tick(): string {
    this.clock += 1;
    return new Date(Date.UTC(2026, 11, 6, 9, this.clock)).toISOString();
  }

  private notFound(): TasksAnswer {
    return { status: 404, body: { code: 'TASK_NOT_FOUND' } };
  }

  static handles(pathname: string): boolean {
    return pathname === '/api/tasks' || pathname.startsWith('/api/tasks/');
  }
}
