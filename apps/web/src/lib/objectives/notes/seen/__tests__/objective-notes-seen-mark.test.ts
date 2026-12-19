import { describe, expect, it, vi } from 'vitest';
import { ObjectiveNotesSeenMark } from '#lib/objectives/notes/seen/objective-notes-seen-mark.ts';
import type { ObjectiveNotesState } from '#lib/objectives/notes/objective-notes-state.ts';
import { SampleNotes } from '#lib/objectives/notes/__tests__/support/sample-notes.ts';

const scope = { repository: 'acme/app', kind: 'epic', id: '41' } as const;

const readAt = '2026-12-05T10:00:00.000Z';

const withNewNote: ObjectiveNotesState = {
  status: 'loaded',
  scope,
  notes: [SampleNotes.decision({ isNew: true })],
  readAt,
};

const withSeenNote: ObjectiveNotesState = {
  status: 'loaded',
  scope,
  notes: [SampleNotes.decision({ isNew: false })],
  readAt,
};

/** A fetch that answers every post and keeps the `readAt` each carried. */
class Posts {
  readonly readAts: FormDataEntryValue[] = [];

  readonly fetch: typeof fetch = async (_input, init) => {
    if (init?.body instanceof FormData) {
      const readAt = init.body.get('readAt');
      if (readAt !== null) this.readAts.push(readAt);
    }
    return new Response('{}');
  };
}

describe('ObjectiveNotesSeenMark.postIfDue', () => {
  it('posts the mark to the page’s action when a shown note is new', async () => {
    const fetcher = vi.fn(async () => new Response('{}'));

    const posted = await ObjectiveNotesSeenMark.postIfDue({
      notes: withNewNote,
      area: null,
      fetch: fetcher,
    });

    expect(posted).toBe(true);
    expect(fetcher).toHaveBeenCalledWith(
      '?/markNotesSeen',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('posts the time Mission Control read the notes in the body', async () => {
    const posts = new Posts();

    await ObjectiveNotesSeenMark.postIfDue({
      notes: withNewNote,
      area: null,
      fetch: posts.fetch,
    });

    expect(posts.readAts).toEqual([readAt]);
  });

  it.each([
    ['no note is new', withSeenNote],
    ['the notes failed to load', { status: 'failed' } as const],
  ])('does not post when %s', async (_reason, notes) => {
    const fetcher = vi.fn(async () => new Response('{}'));

    const posted = await ObjectiveNotesSeenMark.postIfDue({
      notes,
      area: null,
      fetch: fetcher,
    });

    expect(posted).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('leaves the mark for the next visit when the post fails', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('offline'));

    await expect(
      ObjectiveNotesSeenMark.postIfDue({
        notes: withNewNote,
        area: null,
        fetch: fetcher,
      }),
    ).resolves.toBe(false);
  });
});

describe('ObjectiveNotesSeenMark.postIfDue with an area filter', () => {
  const toolingOnly: ObjectiveNotesState = {
    status: 'loaded',
    scope,
    notes: [SampleNotes.problem({ area: 'tooling', isNew: true })],
    readAt,
  };
  const hiddenAndShown: ObjectiveNotesState = {
    status: 'loaded',
    scope,
    notes: [
      SampleNotes.problem({ area: 'tooling', isNew: true }),
      SampleNotes.decision({ isNew: true }),
    ],
    readAt,
  };

  it('does not post when the only new note is a problem the area hides', async () => {
    const fetcher = vi.fn(async () => new Response('{}'));

    const posted = await ObjectiveNotesSeenMark.postIfDue({
      notes: toolingOnly,
      area: 'prompt',
      fetch: fetcher,
    });

    expect(posted).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([null, 'tooling'])(
    'posts with the read time when the area is %s',
    async (area) => {
      const posts = new Posts();

      const posted = await ObjectiveNotesSeenMark.postIfDue({
        notes: toolingOnly,
        area,
        fetch: posts.fetch,
      });

      expect(posted).toBe(true);
      expect(posts.readAts).toEqual([readAt]);
    },
  );

  it('does not post when a hidden new note sits beside a shown one', async () => {
    const fetcher = vi.fn(async () => new Response('{}'));

    const posted = await ObjectiveNotesSeenMark.postIfDue({
      notes: hiddenAndShown,
      area: 'prompt',
      fetch: fetcher,
    });

    expect(posted).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
