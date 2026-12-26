import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { StubWaitingMessages } from '#support/tasks/chat/stub-waiting-messages.ts';
import {
  StubChatRecords,
  type StubEntry,
} from '#support/tasks/chat/stub-chat-records.ts';
import { imagePath, StubChatImages } from '#support/tasks/stub-chat-images.ts';

export const chatThreadId = '20000000-0000-4000-8000-0000000000c1';
export const chatTaskId = '10000000-0000-4000-8000-0000000000c1';
export const chatQuestionId = 'c0000000-0000-4000-8000-000000000012';
/** The question of the `ask-banner` item, which the chat lists ahead of `chatQuestionId` when it asks two. */
export const chatNewerQuestionId = 'c0000000-0000-4000-8000-000000000013';

interface ChatAnswer {
  status: number;
  body: object | null;
}

const messageBodySchema = z.object({
  text: z.string().trim().min(1),
  imageIds: z.array(z.string()).default([]),
  sendNow: z.boolean().optional(),
});

const controlPath = /^\/api\/tasks\/__stub\/chat\/(?<action>[\w-]+)$/u;
const chatPath =
  /^\/api\/tasks\/(?<id>[\w-]+)(?:\/(?<action>[\w-]+)(?:\/(?<seq>\d+))?)?$/u;

export const stubTaskChatPropsSchema = z.object({
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

export type StubTaskChatProps = z.input<typeof stubTaskChatPropsSchema>;

/**
 * One chat in Mission Control's task routes for the e2e tests: a thread with one chat task on
 * Studio Mac, served the way `GET /api/tasks/:taskId`, `GET .../transcript`, `POST .../messages`,
 * `PATCH .../messages/:seq` and `POST .../cancel` serve a real one. It does not exist until
 * `POST /api/tasks/__stub/chat/start?state=` makes it, with an owner line, an agent line and a
 * tool line stored; with `&objective=` its thread is linked to that objective, and each state change
 * publishes `task.thread-updated` too. Controls under `/api/tasks/__stub/chat/`: `delta?text=` publishes
 * `task.text-delta`, `says?text=&silent=` stores an agent line, or with `by=` an owner line
 * written by that other person, and publishes
 * `task.transcript-updated` unless silent, `state?state=` moves the task and publishes
 * `task.updated`, `images?on=0` takes image storage away, `refuse-upload` makes the next upload answer 422, `ask?two=`
 * opens a question on the task (two, newest first, with `two=1`) and `ask?answered=1` closes them, `refuse-next` makes the next message answer 409, and
 * `received` lists what was taken: message texts and the bodies posted with them, their images
 * and uploads, with `edits`, the bodies patched onto waiting lines, and `wholeReads`, how often the
 * transcript was read from its start. A posted message waits until `deliver?seq=` marks it taken in
 * and publishes `task.message-delivered`; `take-next` has the next edit answer 409 as for a message
 * already fetched, and `edits?seq=&text=` changes a line as another tab would, publishing
 * `task.message-edited`.
 */
export class StubTaskChat {
  /** The chat's images, which the server answers for `GET` itself. */
  readonly images = new StubChatImages();
  private readonly publish: (frame: { type: string; data: object }) => void;
  private started = false;
  private state = 'running';
  private entries: StubEntry[] = [];
  private questionIds: string[] = [];
  private sent: string[] = [];
  private posted: z.infer<typeof messageBodySchema>[] = [];
  private refuseNext = false;
  private readonly waiting: StubWaitingMessages;
  private clock = 0;
  private objectiveId: string | null = null;
  private wholeReads = 0;

  constructor(props: StubTaskChatProps) {
    this.publish = stubTaskChatPropsSchema.parse(props).publish;
    this.waiting = new StubWaitingMessages({ publish: this.publish });
  }

  reset(): void {
    this.started = false;
    this.state = 'running';
    this.entries = [];
    this.questionIds = [];
    this.sent = [];
    this.images.reset();
    this.posted = [];
    this.refuseNext = false;
    this.waiting.reset();
    this.clock = 0;
    this.objectiveId = null;
    this.wholeReads = 0;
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
    const image = imagePath.exec(props.pathname)?.groups;
    const named = image ?? chatPath.exec(props.pathname)?.groups;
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
        body: {
          thread: StubChatRecords.thread(),
          tasks: [StubChatRecords.task(this.state)],
        },
      };
    }
    if (image !== undefined) {
      return this.images.take({
        method: props.method,
        sha256: image['sha256'],
      });
    }
    return this.route({
      ...props,
      action: named?.['action'],
      seq: Number(named?.['seq']),
    });
  }

  private route(props: {
    method: string;
    query: URLSearchParams;
    body: string;
    action: string | undefined;
    seq: number;
  }): ChatAnswer {
    if (props.method === 'GET' && props.action === undefined) {
      return { status: 200, body: this.chatView() };
    }
    if (props.method === 'GET' && props.action === 'transcript') {
      const afterSeq = Number(props.query.get('afterSeq') ?? 0);
      if (afterSeq === 0) this.wholeReads += 1;
      const limit = Number(props.query.get('limit') ?? this.entries.length);
      const entries = this.entries
        .filter(({ seq }) => seq > afterSeq)
        .slice(0, limit);
      return { status: 200, body: { entries, nextAfterSeq: null } };
    }
    if (props.method === 'PATCH') {
      return this.waiting.edit({
        entry: this.lineOf(props.seq),
        body: props.body,
      });
    }
    if (props.action === 'messages') return this.take(props.body);
    if (props.action === 'cancel') {
      this.moveTo('cancelled');
      return { status: 200, body: StubChatRecords.task(this.state) };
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
    this.posted.push(message.data);
    this.images.recordSentImages(message.data.imageIds);
    const entry = this.store('owner', message.data.text, {
      imageIds: message.data.imageIds,
    });
    if (this.state === 'resumable') this.moveTo('queued');
    return { status: 201, body: entry };
  }

  private control(action: string, query: URLSearchParams): ChatAnswer {
    const text = query.get('text') ?? '';
    if (action === 'start') this.start(query);
    else if (action === 'delta') this.publishDelta(text);
    else if (action === 'says') {
      this.says(text, query);
    } else if (action === 'state') this.moveTo(query.get('state') ?? 'running');
    else if (action === 'ask') this.ask(query);
    else if (action === 'refuse-next') this.refuseNext = true;
    else if (action === 'take-next') this.waiting.takeNext();
    else if (action === 'deliver') this.deliver(query);
    else if (action === 'edits') this.editElsewhere(query);
    else if (action === 'refuse-upload') this.images.refuseNextUpload();
    else if (action === 'images') this.images.setAvailable(query);
    else if (action === 'received') {
      return {
        status: 200,
        body: {
          sent: this.sent,
          posted: this.posted,
          edits: this.waiting.edits,
          wholeReads: this.wholeReads,
          ...this.images.received(),
        },
      };
    }
    return { status: 204, body: null };
  }

  private lineOf(seq: number): StubEntry | undefined {
    return this.entries.find((entry) => entry.seq === seq);
  }

  private deliver(query: URLSearchParams): void {
    const entry = this.lineOf(Number(query.get('seq')));
    if (entry !== undefined) this.waiting.deliver(entry, this.tick());
  }

  private editElsewhere(query: URLSearchParams): void {
    const entry = this.lineOf(Number(query.get('seq')));
    if (entry !== undefined) {
      this.waiting.rewrite(entry, query.get('text') ?? '');
    }
  }

  private says(text: string, query: URLSearchParams): void {
    const by = query.get('by');
    const silent = query.get('silent') === '1';
    if (by === null) {
      this.store('agent', text, { silent });
      return;
    }
    this.store('owner', text, {
      silent,
      author: { userId: '00000000-0000-4000-8000-0000000000e1', name: by },
      delivered: true,
    });
  }

  private start(query: URLSearchParams): void {
    this.reset();
    this.started = true;
    this.state = query.get('state') ?? 'running';
    this.objectiveId = query.get('objective');
    this.store('owner', 'Why is the importer slow?', {
      silent: true,
      delivered: true,
    });
    this.store('agent', 'Let me look at the importer.', { silent: true });
    this.store('tool', '{"file_path":"src/importer.ts"}', {
      silent: true,
      toolName: 'Read',
    });
  }

  /** Opens the layout question, or with `two` the banner question as well, listed first as the newer one. With `answered` none stays open. */
  private ask(query: URLSearchParams): void {
    const answered = query.get('answered') === '1';
    const opened =
      query.get('two') === '1'
        ? [chatNewerQuestionId, chatQuestionId]
        : [chatQuestionId];
    this.questionIds = answered ? [] : opened;
    this.moveTo(answered ? 'running' : 'waiting_on_you');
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
    options: {
      silent?: boolean;
      toolName?: string;
      imageIds?: string[];
      author?: NonNullable<StubEntry['author']>;
      delivered?: boolean;
    } = {},
  ): StubEntry {
    const entry: StubEntry = {
      id: randomUUID(),
      seq: this.entries.length + 1,
      role,
      text,
      toolName: options.toolName ?? null,
      imageIds: options.imageIds ?? [],
      createdAt: this.tick(),
      deliveredAt: null,
    };
    if (options.delivered === true) entry.deliveredAt = entry.createdAt;
    if (options.author !== undefined) {
      entry.author = options.author;
    }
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
    if (this.objectiveId === null) return;
    this.publish({
      type: 'task.thread-updated',
      data: {
        threadId: chatThreadId,
        status: 'open',
        objectiveId: this.objectiveId,
      },
    });
  }

  private chatView() {
    return {
      ...StubChatRecords.task(this.state),
      interruptRequestedAt: null,
      imagesAvailable: this.images.imagesAvailable,
      openQuestions: this.questionIds.map((questionId) => ({ questionId })),
    };
  }

  private tick(): string {
    this.clock += 1;
    return StubChatRecords.at(this.clock);
  }
}
