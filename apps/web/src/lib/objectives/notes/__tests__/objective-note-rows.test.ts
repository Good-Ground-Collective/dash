import { describe, expect, it } from 'vitest';
import { ObjectiveNoteArea } from '#lib/objectives/notes/objective-note-area.ts';
import { ObjectiveNoteRows } from '#lib/objectives/notes/objective-note-rows.ts';
import { SampleNotes } from './support/sample-notes.ts';

const now = new Date('2026-12-05T10:05:00.000Z');

describe('ObjectiveNoteRows.groups', () => {
  it('groups notes by kind in a fixed order and leaves out a kind with none', () => {
    const groups = ObjectiveNoteRows.groups({
      notes: [SampleNotes.handoff(), SampleNotes.decision()],
      area: null,
      now,
    });

    expect(groups.map(({ key, title }) => [key, title])).toEqual([
      ['decision', 'Decisions'],
      ['handoff', 'Handoffs'],
    ]);
  });

  it('words each note with its fields, ticket and how long ago it was written', () => {
    const [group] = ObjectiveNoteRows.groups({
      notes: [SampleNotes.decision({ ticket: 'acme/app#41' })],
      area: null,
      now,
    });

    expect(group?.rows[0]).toMatchObject({
      ticket: 'acme/app#41',
      writtenAt: '5 minutes ago',
      writtenAtIso: '2026-12-05T10:00:00.000Z',
    });
    expect(group?.rows[0]?.fields.map(({ name }) => name)).toEqual([
      'question',
      'choice',
      'reason',
    ]);
  });
});

describe('ObjectiveNoteRows authors', () => {
  it.each([
    ['dash', 'In Dash'],
    ['terminal', 'In the terminal'],
  ] as const)('names the owner You, %s answered in %s', (answeredIn, place) => {
    const [group] = ObjectiveNoteRows.groups({
      notes: [SampleNotes.decision({ author: SampleNotes.owner(answeredIn) })],
      area: null,
      now,
    });

    expect(group?.rows[0]).toMatchObject({ author: 'You', place });
  });

  it('names an agent by the shared rule', () => {
    const [group] = ObjectiveNoteRows.groups({
      notes: [SampleNotes.problem()],
      area: null,
      now,
    });

    expect(group?.rows[0]).toMatchObject({
      author: 'agent on juniper',
      place: null,
    });
  });
});

describe('ObjectiveNoteRows replacements', () => {
  it('shows what replaced a decision and who wrote it', () => {
    const [group] = ObjectiveNoteRows.groups({
      notes: [
        SampleNotes.decision({
          replacedBy: {
            noteId: '30000000-0000-4000-8000-000000000009',
            kind: 'decision',
            question: 'Which store?',
            choice: 'In memory',
            writtenAt: '2026-12-05T10:04:00.000Z',
            author: SampleNotes.owner('dash'),
          },
        }),
      ],
      area: null,
      now,
    });

    expect(group?.rows[0]?.replacement).toEqual({
      headline: 'In memory',
      author: 'You',
      place: 'In Dash',
      writtenAt: '1 minute ago',
    });
  });

  it('marks a problem as fixed or not and a note without a replacement as current', () => {
    const groups = ObjectiveNoteRows.groups({
      notes: [SampleNotes.problem({ fixed: true }), SampleNotes.observation()],
      area: null,
      now,
    });

    expect(groups[0]?.rows[0]).toMatchObject({
      fixed: true,
      replacement: null,
    });
    expect(groups[1]?.rows[0]).toMatchObject({
      fixed: null,
      replacement: null,
    });
  });
});

describe('ObjectiveNoteRows filtering', () => {
  const notes = [
    SampleNotes.problem({
      noteId: '30000000-0000-4000-8000-000000000011',
      area: 'tooling',
    }),
    SampleNotes.problem({
      noteId: '30000000-0000-4000-8000-000000000012',
      area: 'prompt',
    }),
    SampleNotes.decision(),
  ];

  it('filters problems by area and keeps the other kinds', () => {
    const groups = ObjectiveNoteRows.groups({ notes, area: 'prompt', now });

    expect(groups.map(({ key }) => key)).toEqual(['decision', 'problem']);
    expect(groups[1]?.rows.map(({ area }) => area)).toEqual(['prompt']);
  });

  it('shows every problem when no area is chosen', () => {
    const groups = ObjectiveNoteRows.groups({ notes, area: null, now });

    expect(groups[1]?.rows).toHaveLength(2);
  });

  it('offers each area once, with the chosen one even when no problem names it', () => {
    expect(ObjectiveNoteArea.optionsOf({ notes, area: 'harness' })).toEqual([
      'harness',
      'prompt',
      'tooling',
    ]);
  });

  it('reads the area from the address and ignores a blank one', () => {
    expect(ObjectiveNoteArea.of(new URL('http://x/?area=code'))).toBe('code');
    expect(ObjectiveNoteArea.of(new URL('http://x/?area=%20'))).toBeNull();
    expect(ObjectiveNoteArea.of(new URL('http://x/'))).toBeNull();
  });
});
