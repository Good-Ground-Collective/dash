import { isActionFailure } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import {
  MissionControlObjectiveResearchAction,
  type ObjectiveResearchActionEvent,
} from '#lib/server/objectives/objective-research-action.ts';

const threadId = '20000000-0000-4000-8000-000000000001';
const benchId = '30000000-0000-4000-8000-000000000001';

interface Sent {
  path: string;
  body: unknown;
}

/** One post of the Research this form on an objective's page, with Mission Control taking it or refusing with `refusal`. */
class Post {
  readonly sent: Sent[] = [];

  constructor(
    private readonly props: {
      fields: Record<string, string>;
      refusal?: { status: number; code: string };
    },
  ) {}

  get event(): ObjectiveResearchActionEvent {
    const form = new FormData();
    for (const [name, value] of Object.entries(this.props.fields)) {
      form.set(name, value);
    }
    return {
      params: { id: 'E_passkeys' },
      request: new Request('https://dash.example.test/objectives/E_passkeys', {
        method: 'POST',
        body: form,
      }),
      fetch: async (input, init) => {
        this.sent.push({
          path: new URL(String(input)).pathname,
          body: JSON.parse(String(init?.body ?? 'null')),
        });
        const { refusal } = this.props;
        if (refusal !== undefined) {
          return Response.json(
            { code: refusal.code },
            { status: refusal.status },
          );
        }
        return Response.json(
          {
            thread: {
              id: threadId,
              title: 'Which queue?',
              status: 'open',
              createdAt: '2026-12-05T10:00:00.000Z',
              updatedAt: '2026-12-05T10:00:00.000Z',
              answeredAt: null,
            },
            task: SampleTasks.task({ threadId }),
          },
          { status: 201 },
        );
      },
    };
  }
}

const action = new MissionControlObjectiveResearchAction({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlObjectiveResearchAction research', () => {
  it('posts the question with the page’s objective and opens the new thread', async () => {
    const post = new Post({ fields: { question: ' Which queue? ', benchId } });

    await expect(action.research(post.event)).rejects.toMatchObject({
      status: 303,
      location: `/tasks/${threadId}`,
    });
    expect(post.sent).toEqual([
      {
        path: '/api/tasks',
        body: { question: 'Which queue?', benchId, objectiveId: 'E_passkeys' },
      },
    ]);
  });

  it('leaves the bench out when none was chosen, so the default bench is used', async () => {
    const post = new Post({
      fields: { question: 'Which queue?', benchId: '' },
    });

    await action.research(post.event).catch(() => undefined);

    expect(post.sent[0]?.body).toEqual({
      question: 'Which queue?',
      objectiveId: 'E_passkeys',
    });
  });
});

describe('MissionControlObjectiveResearchAction refusals', () => {
  it('shows an error and posts nothing for an empty question', async () => {
    const post = new Post({ fields: { question: '   ', benchId } });

    const reply = await action.research(post.event);

    expect(isActionFailure(reply)).toBe(true);
    expect(reply).toMatchObject({
      status: 400,
      data: {
        taskForm: { form: 'ask', message: expect.stringContaining('4,000') },
      },
    });
    expect(post.sent).toEqual([]);
  });

  it('says the objective is gone when Mission Control cannot find it, and hands the question back', async () => {
    const post = new Post({
      fields: { question: 'Which queue?', benchId },
      refusal: { status: 404, code: 'OBJECTIVE_NOT_FOUND' },
    });

    const reply = await action.research(post.event);

    expect(reply).toMatchObject({
      status: 404,
      data: {
        taskForm: {
          form: 'ask',
          question: 'Which queue?',
          message: expect.stringContaining('isn’t in your trackers'),
        },
      },
    });
  });

  it('words a refusal for no bench to use', async () => {
    const post = new Post({
      fields: { question: 'Which queue?' },
      refusal: { status: 422, code: 'TASK_NO_BENCH' },
    });

    expect(await action.research(post.event)).toMatchObject({
      status: 422,
      data: { taskForm: { message: 'Choose a bench to run it on.' } },
    });
  });
});
