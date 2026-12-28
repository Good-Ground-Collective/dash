import { isActionFailure } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import type { TaskActionEvent } from '#lib/server/tasks/task-action-event.ts';
import { MissionControlTaskActions } from '#lib/server/tasks/task-actions.ts';

const threadId = '20000000-0000-4000-8000-000000000001';
const taskId = '10000000-0000-4000-8000-000000000001';
const benchId = '30000000-0000-4000-8000-000000000001';

interface Sent {
  path: string;
  method: string;
  body: unknown;
}

/** One form post on a Tasks page, with Mission Control taking it or refusing with `status` and `code`. */
class Post {
  readonly sent: Sent[] = [];

  private readonly fields: Record<string, string>;
  private readonly refusal: { status: number; code: string } | undefined;

  constructor(props: {
    fields: Record<string, string>;
    refusal?: { status: number; code: string };
  }) {
    this.fields = props.fields;
    this.refusal = props.refusal;
  }

  get event(): TaskActionEvent {
    const form = new FormData();
    for (const [name, value] of Object.entries(this.fields)) {
      form.set(name, value);
    }
    return {
      params: { id: threadId },
      request: new Request('https://dash.example.test/tasks', {
        method: 'POST',
        body: form,
      }),
      fetch: async (input, init) => {
        const text = await new Response(init?.body ?? null).text();
        const body: unknown = text === '' ? null : JSON.parse(text);
        this.sent.push({
          path: new URL(String(input)).pathname,
          method: init?.method ?? 'GET',
          body,
        });
        if (this.refusal !== undefined) {
          return Response.json(
            { code: this.refusal.code },
            { status: this.refusal.status },
          );
        }
        return this.accept(new URL(String(input)).pathname);
      },
    };
  }

  private accept(path: string): Response {
    const thread = {
      id: threadId,
      title: 'Which queue?',
      status: 'open',
      createdAt: '2026-12-05T10:00:00.000Z',
      updatedAt: '2026-12-05T10:00:00.000Z',
      answeredAt: null,
    };
    if (path === '/api/tasks') {
      return Response.json(
        { thread, task: SampleTasks.task({ threadId }) },
        { status: 201 },
      );
    }
    if (path.endsWith('/answered')) return Response.json(thread);
    return Response.json(SampleTasks.task({ threadId }), { status: 201 });
  }
}

const actions = new MissionControlTaskActions({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlTaskActions ask', () => {
  it('posts the question with the chosen bench and opens the new thread', async () => {
    const post = new Post({
      fields: { question: '  Which queue?  ', benchId },
    });

    await expect(actions.ask(post.event)).rejects.toMatchObject({
      status: 303,
      location: `/tasks/${threadId}`,
    });
    expect(post.sent).toEqual([
      {
        path: '/api/tasks',
        method: 'POST',
        body: { question: 'Which queue?', benchId },
      },
    ]);
  });

  it('leaves the bench out when none was chosen, so the default bench is used', async () => {
    const post = new Post({
      fields: { question: 'Which queue?', benchId: '' },
    });

    await actions.ask(post.event).catch(() => undefined);

    expect(post.sent[0]?.body).toEqual({ question: 'Which queue?' });
  });

  it.each([
    ['empty', '   '],
    ['over 4,000 characters', 'x'.repeat(4001)],
  ])(
    'shows an error and posts nothing for a question that is %s',
    async (_, question) => {
      const post = new Post({ fields: { question, benchId } });

      const reply = await actions.ask(post.event);

      expect(isActionFailure(reply)).toBe(true);
      expect(reply).toMatchObject({
        status: 400,
        data: {
          taskForm: { form: 'ask', message: expect.stringContaining('4,000') },
        },
      });
      expect(post.sent).toEqual([]);
    },
  );

  it('tells the person to choose a bench when there is no default and none was chosen', async () => {
    const post = new Post({
      fields: { question: 'Which queue?' },
      refusal: { status: 422, code: 'TASK_NO_BENCH' },
    });

    const reply = await actions.ask(post.event);

    expect(reply).toMatchObject({
      status: 422,
      data: {
        taskForm: {
          message: 'Choose a bench to run it on.',
          question: 'Which queue?',
        },
      },
    });
  });
});

describe('MissionControlTaskActions on a thread', () => {
  it('follows up on the thread with a new question', async () => {
    const post = new Post({ fields: { question: 'And then?', benchId } });

    const reply = await actions.followUp(post.event);

    expect(reply).toEqual({
      taskForm: {
        form: 'followUp',
        taskId: null,
        question: null,
        message: null,
      },
    });
    expect(post.sent).toEqual([
      {
        path: `/api/tasks/threads/${threadId}/follow-ups`,
        method: 'POST',
        body: { question: 'And then?', benchId },
      },
    ]);
  });

  it('marks the thread answered', async () => {
    const post = new Post({ fields: {} });

    await actions.markAnswered(post.event);

    expect(post.sent).toMatchObject([
      { path: `/api/tasks/threads/${threadId}/answered`, method: 'POST' },
    ]);
  });
});

describe('MissionControlTaskActions on a task', () => {
  it.each([
    ['cancel', 'cancel'],
    ['retry', 'retry'],
  ] as const)('calls the %s route for the posted task', async (name, route) => {
    const post = new Post({ fields: { taskId } });

    await actions[name](post.event);

    expect(post.sent).toMatchObject([
      { path: `/api/tasks/${taskId}/${route}`, method: 'POST' },
    ]);
  });

  it('refuses a cancel with no task and calls nothing', async () => {
    const post = new Post({ fields: {} });

    const reply = await actions.cancel(post.event);

    expect(isActionFailure(reply)).toBe(true);
    expect(post.sent).toEqual([]);
  });

  it('says why Mission Control refused a cancel, on that task', async () => {
    const post = new Post({
      fields: { taskId },
      refusal: { status: 409, code: 'TASK_ALREADY_ENDED' },
    });

    const reply = await actions.cancel(post.event);

    expect(reply).toMatchObject({
      status: 409,
      data: {
        taskForm: {
          form: 'cancel',
          taskId,
          message: expect.stringContaining('already ended'),
        },
      },
    });
  });

  it('keeps the page when Mission Control is unreachable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event: TaskActionEvent = {
      ...new Post({ fields: { taskId } }).event,
      fetch: () => Promise.reject(new Error('connection refused')),
    };

    const reply = await actions.retry(event);

    expect(reply).toMatchObject({
      status: 502,
      data: { taskForm: { message: expect.stringContaining('Try again') } },
    });
  });
});

describe('MissionControlTaskActions and the local network', () => {
  const question = 'Which queue?';

  it.each([
    {
      fields: { kind: 'chat', network: 'local' },
      body: { question, kind: 'chat', network: 'local' },
    },
    {
      fields: { kind: 'chat', network: 'internet' },
      body: { question, kind: 'chat' },
    },
    {
      fields: { kind: 'research', network: 'local' },
      body: { question, kind: 'research' },
    },
  ])('posts $body for $fields', async ({ fields, body }) => {
    const post = new Post({ fields: { question, ...fields } });

    await expect(actions.ask(post.event)).rejects.toMatchObject({
      status: 303,
    });

    expect(post.sent[0]?.body).toEqual(body);
  });

  it('never asks for it on a follow-up', async () => {
    const post = new Post({
      fields: { question, kind: 'chat', network: 'local' },
    });

    await actions.followUp(post.event);

    expect(post.sent[0]?.body).toEqual({ question });
  });
});
