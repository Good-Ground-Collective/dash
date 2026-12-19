import { isActionFailure } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissionControlObjectiveNoteActions } from '#lib/server/objectives/objective-note-actions.ts';
import type { ObjectiveNoteActionEvent } from '#lib/server/objectives/objective-note-action-event.ts';

const noteId = '30000000-0000-4000-8000-000000000001';
const readAt = '2026-12-05T10:00:00.000Z';

/**
 * One form post on an objective's page, with Mission Control taking the change or refusing it with
 * `status` and `code`.
 */
class Post {
  readonly sent: { url: string; method: string; body: string }[] = [];
  private readonly refusal: { status: number; code: string } | undefined;
  private readonly form: FormData;

  constructor(props: {
    fields: Record<string, string>;
    refusal?: { status: number; code: string };
  }) {
    this.refusal = props.refusal;
    this.form = new FormData();
    for (const [name, value] of Object.entries(props.fields)) {
      this.form.set(name, value);
    }
  }

  get event(): ObjectiveNoteActionEvent {
    return {
      params: { id: 'E_passkeys' },
      request: new Request('http://localhost/', {
        method: 'POST',
        body: this.form,
      }),
      fetch: async (input, init) => {
        this.sent.push({
          url: new URL(String(input)).pathname,
          method: init?.method ?? 'GET',
          body: String(init?.body ?? ''),
        });
        if (this.refusal !== undefined) {
          return Response.json(
            { code: this.refusal.code },
            { status: this.refusal.status },
          );
        }
        return init?.method === 'DELETE'
          ? new Response(null, { status: 204 })
          : Response.json(editedNote);
      },
    };
  }
}

const editedNote = {
  noteId,
  scope: { repository: 'acme/app', kind: 'epic', id: '41' },
  ticket: null,
  writtenAt: '2026-12-05T10:00:00.000Z',
  editedAt: '2026-12-05T10:06:00.000Z',
  author: {
    kind: 'owner',
    answeredIn: 'dash',
    questionId: '40000000-0000-4000-8000-000000000001',
  },
  kind: 'decision',
  question: 'Which store?',
  choice: 'In memory',
  replacedBy: null,
  isNew: false,
};

const actions = new MissionControlObjectiveNoteActions({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlObjectiveNoteActions editNote', () => {
  it('sends the changed fields to the note’s address and leaves blank ones as they are', async () => {
    const post = new Post({
      fields: { noteId, choice: ' In memory ', reason: '' },
    });

    await expect(actions.editNote(post.event)).resolves.toEqual({
      note: { id: noteId, message: null },
    });
    expect(post.sent).toEqual([
      {
        url: `/objectives/E_passkeys/notes/${noteId}`,
        method: 'PATCH',
        body: JSON.stringify({ choice: 'In memory' }),
      },
    ]);
  });

  it('refuses a form that changes nothing, for its note, without asking Mission Control', async () => {
    const post = new Post({ fields: { noteId, choice: ' ' } });

    const reply = await actions.editNote(post.event);

    expect(isActionFailure(reply)).toBe(true);
    expect(reply).toMatchObject({
      status: 400,
      data: {
        note: {
          id: noteId,
          message: expect.stringContaining('can’t clear a field'),
        },
      },
    });
    expect(post.sent).toEqual([]);
  });

  it('refuses a form with no readable note id without naming a note', async () => {
    const reply = await actions.editNote(
      new Post({ fields: { noteId: 'nope', choice: 'In memory' } }).event,
    );

    expect(reply).toMatchObject({ status: 400, data: { note: { id: null } } });
  });
});

describe('MissionControlObjectiveNoteActions editNote refusals', () => {
  it.each([
    [404, 'MISSION_NOTE_NOT_FOUND', 'gone'],
    [400, 'MISSION_NOTE_EDIT_INVALID', 'can’t take those words'],
  ])('says why a %s %s refusal was not taken', async (status, code, words) => {
    const reply = await actions.editNote(
      new Post({
        fields: { noteId, choice: 'In memory' },
        refusal: { status, code },
      }).event,
    );

    expect(reply).toMatchObject({
      status,
      data: { note: { id: noteId, message: expect.stringContaining(words) } },
    });
  });

  it('keeps the page when Mission Control is unreachable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const reply = await actions.editNote(
      new Post({
        fields: { noteId, choice: 'In memory' },
        refusal: { status: 503, code: 'UNAVAILABLE' },
      }).event,
    );

    expect(reply).toMatchObject({
      status: 503,
      data: {
        note: { message: 'Mission Control didn’t save that. Try again.' },
      },
    });
  });
});

describe('MissionControlObjectiveNoteActions deleteNote', () => {
  it('deletes the note at its address', async () => {
    const post = new Post({ fields: { noteId } });

    await expect(actions.deleteNote(post.event)).resolves.toEqual({
      note: { id: noteId, message: null },
    });
    expect(post.sent).toEqual([
      {
        url: `/objectives/E_passkeys/notes/${noteId}`,
        method: 'DELETE',
        body: '',
      },
    ]);
  });

  it('refuses a form with no note without asking Mission Control', async () => {
    const post = new Post({ fields: {} });

    const reply = await actions.deleteNote(post.event);

    expect(reply).toMatchObject({ status: 400 });
    expect(post.sent).toEqual([]);
  });

  it('says the note is gone when Mission Control no longer has it', async () => {
    const reply = await actions.deleteNote(
      new Post({
        fields: { noteId },
        refusal: { status: 404, code: 'MISSION_NOTE_NOT_FOUND' },
      }).event,
    );

    expect(reply).toMatchObject({
      status: 404,
      data: { note: { message: expect.stringContaining('gone') } },
    });
  });

  it('keeps the page when Mission Control is unreachable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const reply = await actions.deleteNote(
      new Post({
        fields: { noteId },
        refusal: { status: 503, code: 'UNAVAILABLE' },
      }).event,
    );

    expect(reply).toMatchObject({
      status: 503,
      data: {
        note: { message: 'Mission Control didn’t delete that. Try again.' },
      },
    });
  });
});

describe('MissionControlObjectiveNoteActions markNotesSeen', () => {
  it('records the objective’s notes as seen at its address', async () => {
    const post = new Post({ fields: { readAt } });

    await expect(actions.markNotesSeen(post.event)).resolves.toEqual({
      note: { id: null, message: null },
    });
    expect(post.sent).toEqual([
      {
        url: '/objectives/E_passkeys/notes/seen',
        method: 'POST',
        body: JSON.stringify({ readAt }),
      },
    ]);
  });

  it.each([
    ['no read time', {}],
    ['a malformed read time', { readAt: 'yesterday' }],
  ])(
    'refuses a form with %s without calling Mission Control',
    async (_why, fields) => {
      const post = new Post({ fields });

      const reply = await actions.markNotesSeen(post.event);

      expect(reply).toMatchObject({ status: 400 });
      expect(post.sent).toEqual([]);
    },
  );

  it('answers a failure when Mission Control does not take it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const reply = await actions.markNotesSeen(
      new Post({
        fields: { readAt },
        refusal: { status: 503, code: 'UNAVAILABLE' },
      }).event,
    );

    expect(reply).toMatchObject({ status: 502 });
  });
});
