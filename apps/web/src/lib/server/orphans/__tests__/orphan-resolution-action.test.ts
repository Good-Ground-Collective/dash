import { isActionFailure } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MissionControlOrphanResolutionAction,
  type OrphanActionEvent,
} from '#lib/server/orphans/orphan-resolution-action.ts';

/** One form post, with Mission Control answering the resolve call. */
class OrphanPost {
  readonly sent: { url: string; method: string; body: unknown }[] = [];
  private readonly fields: Record<string, string>;
  private readonly answer: () => Response;

  constructor(props: {
    fields: Record<string, string>;
    answer: () => Response;
  }) {
    this.fields = props.fields;
    this.answer = props.answer;
  }

  get event(): OrphanActionEvent {
    const form = new FormData();
    for (const [name, value] of Object.entries(this.fields)) {
      form.set(name, value);
    }
    return {
      request: new Request('http://localhost/?/orphan', {
        method: 'POST',
        body: form,
      }),
      fetch: async (input, init) => {
        this.sent.push({
          url: String(input),
          method: init?.method ?? 'GET',
          body: JSON.parse(String(init?.body)),
        });
        return this.answer();
      },
    };
  }
}

const resolved = { overlay: null, droppedFields: [] };

const action = new MissionControlOrphanResolutionAction({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlOrphanResolutionAction', () => {
  it.each([
    [
      'deletes',
      { nodeId: 'PVT_gone', action: 'delete' },
      { action: 'delete' },
      'delete',
    ],
    [
      'keeps',
      { nodeId: 'PVT_gone', action: 'keep' },
      { action: 'keep' },
      'keep',
    ],
    [
      'moves',
      { nodeId: 'PVT_gone', action: 'reparent', targetNodeId: 'PVT_docs' },
      { action: 'reparent', targetNodeId: 'PVT_docs' },
      'reparent',
    ],
  ])(
    '%s through the resolve route and names the row',
    async (_label, fields, body, choice) => {
      const post = new OrphanPost({
        fields,
        answer: () => Response.json(resolved),
      });

      await expect(action.resolve(post.event)).resolves.toEqual({
        orphan: {
          id: 'PVT_gone',
          action: choice,
          message: null,
          droppedFields: [],
        },
      });
      expect(post.sent).toEqual([
        {
          url: 'https://api.example.test/objectives/orphans/PVT_gone/resolve',
          method: 'POST',
          body,
        },
      ]);
    },
  );
});

describe('MissionControlOrphanResolutionAction dropped fields', () => {
  it('carries the fields a move left behind to the page', async () => {
    const post = new OrphanPost({
      fields: {
        nodeId: 'PVT_gone',
        action: 'reparent',
        targetNodeId: 'PVT_docs',
      },
      answer: () =>
        Response.json({
          overlay: {
            id: 'PVT_docs',
            parked: true,
            manualProgress: null,
            priority: null,
            dueDate: null,
          },
          droppedFields: ['priority', 'dueDate'],
        }),
    });

    await expect(action.resolve(post.event)).resolves.toEqual({
      orphan: {
        id: 'PVT_gone',
        action: 'reparent',
        message: null,
        droppedFields: ['priority', 'dueDate'],
      },
    });
  });
});

describe('MissionControlOrphanResolutionAction refusals', () => {
  it('asks for another target when the one picked has settings of its own', async () => {
    const post = new OrphanPost({
      fields: {
        nodeId: 'PVT_gone',
        action: 'reparent',
        targetNodeId: 'PVT_docs',
      },
      answer: () =>
        Response.json(
          { code: 'TARGET_HAS_OVERLAY', message: 'Has an overlay' },
          { status: 409 },
        ),
    });

    const result = await action.resolve(post.event);

    expect(isActionFailure(result)).toBe(true);
    expect(result).toMatchObject({
      status: 409,
      data: {
        orphan: {
          id: 'PVT_gone',
          action: 'reparent',
          message:
            'That objective already has settings of its own in Dash. Pick another.',
        },
      },
    });
  });

  it('refuses a move with no target, without calling Mission Control', async () => {
    const post = new OrphanPost({
      fields: { nodeId: 'PVT_gone', action: 'reparent' },
      answer: () => Response.json(resolved),
    });

    const result = await action.resolve(post.event);

    expect(result).toMatchObject({ status: 400 });
    expect(post.sent).toEqual([]);
  });

  it('asks to try again when Mission Control fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const post = new OrphanPost({
      fields: { nodeId: 'PVT_gone', action: 'delete' },
      answer: () => new Response('down', { status: 503 }),
    });

    await expect(action.resolve(post.event)).resolves.toMatchObject({
      status: 503,
      data: {
        orphan: {
          id: 'PVT_gone',
          message: 'Mission Control didn’t save that. Try again.',
        },
      },
    });
  });
});
