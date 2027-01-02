import { z } from 'zod';
import { chatTaskId, chatThreadId } from '#support/tasks/chat/stub-chat-ids.ts';
import { StubChatLines } from '#support/tasks/chat/stub-chat-lines.ts';
import {
  StubChatOptions,
  stubChatSettingsSchema,
} from '#support/tasks/chat/stub-chat-options.ts';
import { StubChatQuestions } from '#support/tasks/chat/stub-chat-questions.ts';
import { StubChatRecords } from '#support/tasks/chat/stub-chat-records.ts';
import { imagePath, StubChatImages } from '#support/tasks/stub-chat-images.ts';

export { chatTaskId, chatThreadId };

interface ChatAnswer {
  status: number;
  body: object | null;
}

const messageBodySchema = z.object({
  text: z.string().trim().min(1),
  imageIds: z.array(z.string()).default([]),
  sendNow: z.boolean().optional(),
  settings: stubChatSettingsSchema.optional(),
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
 * tool line stored; with `&waitingFor=claude_token` it waits for one while queued, and with `&waitingForBench=` a name it waits for the bench so named; with `&benchOffline=1` it is on Attic, which is offline; with `&objective=` its thread is linked to that objective, and each state change
 * publishes `task.thread-updated` too. Controls under `/api/tasks/__stub/chat/`: `delta?text=` publishes
 * `task.text-delta`, `says?text=&silent=` stores an agent line, or with `by=` an owner line
 * written by that other person, and publishes
 * `task.transcript-updated` unless silent, `state?state=` moves the task and publishes
 * `task.updated`, `images?on=0` takes image storage away, `refuse-upload` makes the next upload
 * answer 422, `ask?two=` opens a question on the task (a newer second one with `two=1`),
 * `ask?answered=1` closes them, `close?question=&answer=` answers one, `refuse-next` makes the
 * next message answer 409, and
 * `received` lists what was taken: message texts and the bodies posted with them, their images
 * and uploads, with `edits`, the bodies patched onto waiting lines, and `wholeReads`, how often the
 * transcript was read from its start. A posted message waits until `deliver?seq=` marks it taken in
 * and publishes `task.message-delivered`; `take-next` has the next edit answer 409 as for a message
 * already fetched, and `edits?seq=&text=` changes a line as another tab would, publishing
 * `task.message-edited`.
 *
 * It answers as an older Mission Control, with no model, effort or commands, until
 * `offer?support=&models=&commands=&current=` turns them on, or changes them, and publishes
 * `task.session-options-updated`: support is on unless `support=0`, the models are `default`,
 * `opus` and `haiku`, and the commands `compact`, `clear` and `review`, unless the lists name
 * some of them. `choose?model=&effort=` changes the stored choice as another tab would. A message's
 * `settings` are stored as the choice, publishing `task.updated` when it changes, or answered 422
 * where the bench takes none. `received` counts the reads of `GET .../commands` as
 * `commandReads`, and those of the chat, `GET /api/tasks/:taskId`, as `chatReads`.
 */
export class StubTaskChat {
  /** The chat's images, which the server answers for `GET` itself. */
  readonly images = new StubChatImages();
  private readonly publish: (frame: { type: string; data: object }) => void;
  private started = false;
  private state = 'running';
  private startedWith = new URLSearchParams();
  private readonly lines: StubChatLines;
  private readonly options: StubChatOptions;
  private readonly questions = new StubChatQuestions();
  private sent: string[] = [];
  private posted: z.infer<typeof messageBodySchema>[] = [];
  private refuseNext = false;
  private chatReads = 0;
  private objectiveId: string | null = null;

  constructor(props: StubTaskChatProps) {
    this.publish = stubTaskChatPropsSchema.parse(props).publish;
    this.lines = new StubChatLines({ publish: this.publish });
    this.options = new StubChatOptions({ publish: this.publish });
  }

  reset(): void {
    this.started = false;
    this.state = 'running';
    this.startedWith = new URLSearchParams();
    this.lines.reset();
    this.options.reset();
    this.questions.reset();
    this.sent = [];
    this.images.reset();
    this.posted = [];
    this.refuseNext = false;
    this.chatReads = 0;
    this.objectiveId = null;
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
          tasks: [this.taskRecord()],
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
      this.chatReads += 1;
      return { status: 200, body: this.chatView() };
    }
    if (props.method === 'GET' && props.action === 'transcript') {
      return { status: 200, body: this.lines.read(props.query) };
    }
    if (props.method === 'GET' && props.action === 'commands') {
      return this.options.readCommands();
    }
    if (props.method === 'PATCH') {
      return this.lines.edit({ seq: props.seq, body: props.body });
    }
    if (props.action === 'messages') return this.take(props.body);
    if (props.action === 'cancel') {
      this.moveTo('cancelled');
      return { status: 200, body: this.taskRecord() };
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
    const { settings = {} } = message.data;
    if (this.options.refuses(settings)) {
      return { status: 422, body: { code: 'TASK_BENCH_NO_CHAT_SETTINGS' } };
    }
    this.sent.push(message.data.text);
    this.posted.push(message.data);
    this.images.recordSentImages(message.data.imageIds);
    const entry = this.lines.store('owner', message.data.text, {
      imageIds: message.data.imageIds,
    });
    const rechosen = this.options.keep(settings);
    if (this.state === 'resumable') this.moveTo('queued');
    else if (rechosen) this.moveTo(this.state);
    return { status: 201, body: entry };
  }

  private control(action: string, query: URLSearchParams): ChatAnswer {
    const text = query.get('text') ?? '';
    if (action === 'start') this.start(query);
    else if (action === 'delta') this.publishDelta(text);
    else if (action === 'says') this.lines.says(query);
    else if (action === 'state') this.moveTo(query.get('state') ?? 'running');
    else if (action === 'ask' || action === 'close') {
      const now = () => this.lines.tick();
      this.moveTo(this.questions[action]({ query, now }));
    } else if (action === 'refuse-next') this.refuseNext = true;
    else if (action === 'take-next') this.lines.takeNext();
    else if (action === 'deliver') this.lines.deliver(query);
    else if (action === 'edits') this.lines.editElsewhere(query);
    else if (action === 'offer') this.options.offer(query);
    else if (action === 'choose') this.choose(query);
    else if (action === 'refuse-upload') this.images.refuseNextUpload();
    else if (action === 'images') this.images.setAvailable(query);
    else if (action === 'received') {
      return {
        status: 200,
        body: {
          sent: this.sent,
          posted: this.posted,
          edits: this.lines.edits,
          wholeReads: this.lines.wholeReads,
          commandReads: this.options.commandReads,
          chatReads: this.chatReads,
          ...this.images.received(),
        },
      };
    }
    return { status: 204, body: null };
  }

  private choose(query: URLSearchParams): void {
    this.options.choose(query);
    this.moveTo(this.state);
  }

  private start(query: URLSearchParams): void {
    this.reset();
    this.started = true;
    this.state = query.get('state') ?? 'running';
    this.startedWith = query;
    this.objectiveId = query.get('objective');
    this.lines.store('owner', 'Why is the importer slow?', {
      silent: true,
      delivered: true,
    });
    this.lines.store('agent', 'Let me look at the importer.', {
      silent: true,
    });
    this.lines.store('tool', '{"file_path":"src/importer.ts"}', {
      silent: true,
      toolName: 'Read',
    });
  }

  private publishDelta(text: string): void {
    this.publish({
      type: 'task.text-delta',
      data: { taskId: chatTaskId, threadId: chatThreadId, text },
    });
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
      ...this.taskRecord(),
      interruptRequestedAt: null,
      imagesAvailable: this.images.imagesAvailable,
      ...this.questions.view(),
      ...this.options.view(),
    };
  }

  private taskRecord() {
    return StubChatRecords.task({
      state: this.state,
      startedWith: this.startedWith,
    });
  }
}
