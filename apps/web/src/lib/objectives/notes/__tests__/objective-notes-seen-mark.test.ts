import { describe, expect, it, vi } from 'vitest';
import { ObjectiveNotesSeenMark } from '#lib/objectives/notes/objective-notes-seen-mark.ts';
import type { ObjectiveNotesState } from '#lib/objectives/notes/objective-notes-state.ts';
import { SampleNotes } from './support/sample-notes.ts';

const scope = { repository: 'acme/app', kind: 'epic', id: '41' } as const;

const withNewNote: ObjectiveNotesState = {
  status: 'loaded',
  scope,
  notes: [SampleNotes.decision({ isNew: true })],
};

const withSeenNote: ObjectiveNotesState = {
  status: 'loaded',
  scope,
  notes: [SampleNotes.decision({ isNew: false })],
};

describe('ObjectiveNotesSeenMark.postIfDue', () => {
  it('posts the mark to the page’s action when a shown note is new', async () => {
    const fetcher = vi.fn(async () => new Response('{}'));

    const posted = await ObjectiveNotesSeenMark.postIfDue({
      notes: withNewNote,
      fetch: fetcher,
    });

    expect(posted).toBe(true);
    expect(fetcher).toHaveBeenCalledWith(
      '?/markNotesSeen',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it.each([
    ['no note is new', withSeenNote],
    ['the notes failed to load', { status: 'failed' } as const],
  ])('does not post when %s', async (_reason, notes) => {
    const fetcher = vi.fn(async () => new Response('{}'));

    const posted = await ObjectiveNotesSeenMark.postIfDue({
      notes,
      fetch: fetcher,
    });

    expect(posted).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('leaves the mark for the next visit when the post fails', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('offline'));

    await expect(
      ObjectiveNotesSeenMark.postIfDue({ notes: withNewNote, fetch: fetcher }),
    ).resolves.toBe(false);
  });
});
