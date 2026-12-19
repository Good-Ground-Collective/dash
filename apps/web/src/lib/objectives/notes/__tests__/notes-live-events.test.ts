import { describe, expect, it } from 'vitest';
import { NotesLiveEvents } from '#lib/objectives/notes/notes-live-events.ts';

const own = { repository: 'acme/app', kind: 'epic', id: '41' } as const;

describe('NotesLiveEvents.changedIn', () => {
  it('keeps the event name and accepts a change to the scope the notes are filed under', () => {
    const event = NotesLiveEvents.changedIn(() => own);

    expect(event.name).toBe('mission.notes-changed');
    expect(event.schema.safeParse({ ...own }).success).toBe(true);
  });

  it.each([
    ['repository', { ...own, repository: 'acme/other' }],
    ['kind', { ...own, kind: 'initiative' }],
    ['id', { ...own, id: '42' }],
  ])('drops a change to a scope with another %s', (_part, other) => {
    const event = NotesLiveEvents.changedIn(() => own);

    expect(event.schema.safeParse(other).success).toBe(false);
  });

  it('accepts a change anywhere while the page has no notes to match', () => {
    const event = NotesLiveEvents.changedIn(() => null);

    expect(event.schema.safeParse({ ...own, id: '99' }).success).toBe(true);
  });
});
