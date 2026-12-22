import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { studioMacId } from '#support/tasks/stub-task-benches.ts';

export const chatThreadId = '20000000-0000-4000-8000-0000000000c1';
export const chatTaskId = '10000000-0000-4000-8000-0000000000c1';
export const chatQuestionId = 'c0000000-0000-4000-8000-000000000012';
/** The question of the `ask-banner` item, which the chat lists ahead of `chatQuestionId` when it asks two. */
export const chatNewerQuestionId = 'c0000000-0000-4000-8000-000000000013';

interface ChatAnswer {
  status: number;
  body: object | null;
}

interface StubEntry {
  id: string;
  seq: number;
  role: 'owner' | 'agent' | 'tool';
  text: string;
  toolName: string | null;
  createdAt: string;
}

const messageBodySchema = z.object({ text: z.string().trim().min(1) });
const controlPath = /^\/api\/tasks\/__stub\/chat\/(?<action>[\w-]+)$/u;
const chatPath = /^\/api\/tasks\/(?<id>[\w-]+)(?:\/(?<action>[\w-]+))?$/u;

export const stubTaskChatPropsSchema = z.object({
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

export type StubTaskChatProps = z.input<typeof stubTaskChatPropsSchema>;

/**
 * One chat in Mission Control's task routes for the e2e tests: a thread with one chat task on
 * Studio Mac, served the way `GET /api/tasks/:taskId`, `GET .../transcript`, `POST .../messages`,
 * `POST .../interrupt` and `POST .../cancel` serve a real one. It does not exist until
 * `POST /api/tasks/__stub/chat/start?state=` makes it, with an owner line, an agent line and a
 * tool line stored. Controls under `/api/tasks/__stub/chat/`: `delta?text=` publishes
 * `task.text-delta`, `says?text=&silent=` stores an agent line and publishes
 * `task.transcript-updated` unless silent, `state?state=` moves the task and publishes
 * `task.updated`, `ask?two=` opens a question on the task (two, newest first, with `two=1`), `refuse-next` makes the next message answer
 * 409, and `received` counts the messages and interrupts taken.
 */
export class StubTaskChat {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private started = false;
  private state = 'running';
  private entries: StubEntry[] = [];
  private questionIds: string[] = [];
  private sent: string[] = [];
  private interrupts = 0;
  private refuseNext = false;
  private clock = 0;

  constructor(props: StubTaskChatProps) {
    this.publish = stubTaskChatPropsSchema.parse(props).publish;
  }

  reset(): void {
    this.started = false;
    this.state = 'running';
    this.entries = [];
    this.questionIds = [];
    this.sent = [];
    this.interrupts = 0;
    this.refuseNext = false;
    this.clock = 0;
  }

  /** `null` when the request is none of the chat's. */
  serve(props: {
    method: string;
    pathname: string;
    query: URLSearchParams;
    body: string;
    signedIn: boolean;
  }): ChatAnswer | null {
    const control = controlPath.exec(props.pathname)?.groups?.['action'];
    if (control !== undefined) return this.control(control, props.query);
    const named = chatPath.exec(props.pathname)?.groups;
    const ours =
      named?.['id'] === chatTaskId ||
      props.pathname === `/api/tasks/threads/${chatThreadId}`;
    if (!ours || !this.started) return null;
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (named?.['id'] === 'threads') {
      return {
        status: 200,
        body: { thread: this.thread(), tasks: [this.task()] },
      };
    }
    return this.route({ ...props, action: named?.['action'] });
  }

  private route(props: {
    method: string;
    query: URLSearchParams;
    body: string;
    action: string | undefined;
  }): ChatAnswer {
    if (props.method === 'GET' && props.action === undefined) {
      return { status: 200, body: this.chatView() };
    }
    if (props.method === 'GET' && props.action === 'transcript') {
      const afterSeq = Number(props.query.get('afterSeq') ?? 0);
      const entries = this.entries.filter(({ seq }) => seq > afterSeq);
      return { status: 200, body: { entries, nextAfterSeq: null } };
    }
    if (props.action === 'messages') return this.take(props.body);
    if (props.action === 'interrupt') {
      this.interrupts += 1;
      return { status: 200, body: this.task() };
    }
    if (props.action === 'cancel') {
      this.moveTo('cancelled');
      return { status: 200, body: this.task() };
    }
    return { status: 404, body: { code: 'TASK_NOT_FOUND' } };
  }

  private take(body: string): ChatAnswer {
    const message = messageBodySchema.safeParse(JSON.parse(body || '{}'));
    if (!message.success) return { status: 400, body: { code: 'VALIDATION' } };
    if (
      this.refuseNext ||
      ['done', 'failed', 'cancelled'].includes(this.state)
    ) {
      this.refuseNext = false;
      return { status: 409, body: { code: 'TASK_ALREADY_ENDED' } };
    }
    this.sent.push(message.data.text);
    const entry = this.store('owner', message.data.text);
    if (this.state === 'resumable') this.moveTo('queued');
    return { status: 201, body: entry };
  }

  private control(action: string, query: URLSearchParams): ChatAnswer {
    const text = query.get('text') ?? '';
    if (action === 'start') this.start(query.get('state') ?? 'running');
    else if (action === 'delta') this.publishDelta(text);
    else if (action === 'says') {
      this.store('agent', text, { silent: query.get('silent') === '1' });
    } else if (action === 'state') this.moveTo(query.get('state') ?? 'running');
    else if (action === 'ask') this.ask({ two: query.get('two') === '1' });
    else if (action === 'refuse-next') this.refuseNext = true;
    else if (action === 'received') {
      return {
        status: 200,
        body: { sent: this.sent, interrupts: this.interrupts },
      };
    }
    return { status: 204, body: null };
  }

  private start(state: string): void {
    this.reset();
    this.started = true;
    this.state = state;
    this.store('owner', 'Why is the importer slow?', { silent: true });
    this.store('agent', 'Let me look at the importer.', { silent: true });
    this.store('tool', '{"file_path":"src/importer.ts"}', {
      silent: true,
      toolName: 'Read',
    });
  }

  /** Opens the layout question, or with `two` the banner question as well, listed first as the newer one. */
  private ask(props: { two: boolean }): void {
    this.questionIds = props.two
      ? [chatNewerQuestionId, chatQuestionId]
      : [chatQuestionId];
    this.moveTo('waiting_on_you');
  }

  private publishDelta(text: string): void {
    this.publish({
      type: 'task.text-delta',
      data: { taskId: chatTaskId, threadId: chatThreadId, text },
    });
  }

  private store(
    role: StubEntry['role'],
    text: string,
    options: { silent?: boolean; toolName?: string } = {},
  ): StubEntry {
    const entry: StubEntry = {
      id: randomUUID(),
      seq: this.entries.length + 1,
      role,
      text,
      toolName: options.toolName ?? null,
      createdAt: this.tick(),
    };
    this.entries.push(entry);
    if (options.silent !== true) {
      this.publish({
        type: 'task.transcript-updated',
        data: { taskId: chatTaskId, threadId: chatThreadId, seq: entry.seq },
      });
    }
    return entry;
  }

  private moveTo(state: string): void {
    this.state = state;
    this.publish({
      type: 'task.updated',
      data: { taskId: chatTaskId, threadId: chatThreadId, state },
    });
  }

  private chatView() {
    return {
      ...this.task(),
      interruptRequestedAt: null,
      openQuestions: this.questionIds.map((questionId) => ({ questionId })),
    };
  }

  private thread() {
    return {
      id: chatThreadId,
      title: 'Why is the importer slow?',
      status: 'open',
      createdAt: this.at(0),
      updatedAt: this.at(1),
      answeredAt: null,
    };
  }

  private task() {
    return {
      id: chatTaskId,
      threadId: chatThreadId,
      benchId: studioMacId,
      benchName: 'Studio Mac',
      kind: 'chat',
      question: 'Why is the importer slow?',
      state: this.state,
      failureReason: null,
      failureMessage: null,
      questionId: null,
      queuedAt: this.at(0),
      startedAt: this.at(1),
      endedAt: null,
      cancelRequestedAt: null,
      resultArtifactId: null,
      costUsd: null,
    };
  }

  private tick(): string {
    this.clock += 1;
    return this.at(this.clock);
  }

  private at(minute: number): string {
    return new Date(Date.UTC(2026, 11, 6, 9, minute)).toISOString();
  }
}
