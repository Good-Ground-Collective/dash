import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { StubObjectiveLinks } from '#support/tasks/stub-objective-links.ts';
import { StubTaskReads, threadPath } from '#support/tasks/stub-task-reads.ts';
import {
  type StubBenchLimits,
  StubTaskSettings,
} from '#support/tasks/stub-task-settings.ts';
import {
  type StubQuestion,
  StubTaskQuestion,
} from '#support/tasks/stub-task-question.ts';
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

const stateSchema = z.enum([
  'queued',
  'running',
  'waiting_on_you',
  'done',
  'failed',
  'cancelled',
]);

const taskPath = /^\/api\/tasks\/(?<id>[\w-]+)\/(?<action>cancel|retry)$/u;

/**
 * Mission Control's owner task routes (`/api/tasks`) for the e2e tests' one person, in memory, with
 * the same refusals: 422 `TASK_NO_BENCH` and `TASK_BENCH_NOT_PAIRED`, 404 and 409 (`PUT
 * /api/tasks/settings` answers 404 `BENCH_NOT_FOUND`). It starts with four threads: an open one on
 * Studio Mac whose second task waits on the person, an answered one whose done task has no answer
 * document yet, an open one queued on Attic, which is offline, and an open one queued on Studio Mac
 * and waiting for a Claude token. The default bench is Studio Mac.
 * Controls: `POST /api/tasks/__stub/advance-latest?state=` moves the newest task to a state and
 * publishes `task.updated` and `task.thread-updated`, `POST /api/tasks/__stub/default-bench?benchId=`
 * sets the default bench (none without a value), and `GET /api/tasks/__stub/created` counts the
 * tasks `POST /api/tasks` started. A task started with an `objectiveId` links its thread to that
 * objective: `GET /objectives/:id/tasks` lists those threads newest first, and `task.thread-updated`
 * carries the objective.
 */
export class TasksStub {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private threads: StubThread[] = [];
  private tasks: StubTask[] = [];
  private benches: StubBench[] = [];
  private defaultBenchId: string | null = studioMacId;
  private limits: StubBenchLimits[] = [];
  private readonly links = new StubObjectiveLinks();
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
    this.limits = [];
    this.links.reset();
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
    if (method === 'GET') {
      return StubTaskReads.answer({
        pathname,
        query,
        benches: StubTaskSettings.withSlots({
          benches: this.benches,
          saved: this.limits,
        }),
        defaultBenchId: this.defaultBenchId,
        limits: StubTaskSettings.limitsOf({
          benches: this.benches,
          saved: this.limits,
        }),
        threads: this.threads,
        tasks: this.tasks,
        links: this.links,
      });
    }
    if (method === 'PUT' && pathname === '/api/tasks/settings') {
      const saved = StubTaskSettings.save({
        body: props.body,
        benches: this.benches,
        saved: this.limits,
      });
      if (saved.status === 200) {
        this.defaultBenchId = saved.defaultBenchId;
        this.limits = saved.limits;
      }
      return { status: saved.status, body: saved.body };
    }
    if (pathname === '/api/tasks') return this.start(props.body);
    const thread = threadPath.exec(pathname)?.groups;
    if (thread !== undefined) {
      return this.changeThread({ ...thread, body: props.body });
    }
    const task = taskPath.exec(pathname)?.groups;
    return task === undefined ? this.notFound() : this.changeTask(task);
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
    this.links.link({ threadId: thread.id, objectiveId: refused.objectiveId });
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

  private refuse(body: string): TasksAnswer | StubQuestion {
    return StubTaskQuestion.read({
      body,
      benches: this.benches,
      defaultBenchId: this.defaultBenchId,
    });
  }

  private queue(props: {
    thread: StubThread;
    question: string;
    benchId: string;
    benchName: string;
    network?: 'local';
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
    task.waitingFor = null;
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
      data: {
        threadId: thread.id,
        status: thread.status,
        objectiveId: this.links.of(thread.id),
      },
    });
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
    return (
      pathname === '/api/tasks' ||
      pathname.startsWith('/api/tasks/') ||
      StubObjectiveLinks.objectiveIn(pathname) !== null
    );
  }
}
