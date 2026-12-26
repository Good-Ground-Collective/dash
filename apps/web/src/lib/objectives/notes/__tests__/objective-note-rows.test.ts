import { describe, expect, it } from 'vitest';
import { ObjectiveNoteRows } from '#lib/objectives/notes/objective-note-rows.ts';
import { SampleNotes } from './support/sample-notes.ts';

const now = new Date('2026-12-05T10:05:00.000Z');
const viewerId = 'user-ada';

describe('ObjectiveNoteRows.groups', () => {
  it('groups notes by kind in a fixed order and leaves out a kind with none', () => {
    const groups = ObjectiveNoteRows.groups({
      notes: [SampleNotes.handoff(), SampleNotes.decision()],
      area: null,
      now,
      viewerId,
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
      viewerId,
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
    ['In Dash', 'dash'],
    ['In the terminal', 'terminal'],
  ] as const)(
    'names the owner You and the place “%s” for an answer whose answeredIn is %s',
    (place, answeredIn) => {
      const [group] = ObjectiveNoteRows.groups({
        notes: [
          SampleNotes.decision({
            author: SampleNotes.owner(answeredIn),
            answeredBy: { userId: viewerId, name: 'Ada' },
          }),
        ],
        area: null,
        now,
        viewerId,
      });

      expect(group?.rows[0]).toMatchObject({ author: 'You', place });
    },
  );

  it.each([
    [
      'a colleague by name',
      { userId: 'user-grace', name: 'Grace' },
      { author: 'Grace', place: 'In Dash' },
    ],
    [
      'the place alone when nobody is named',
      null,
      { author: 'In Dash', place: null },
    ],
  ])('names %s', (_name, answeredBy, expected) => {
    const [group] = ObjectiveNoteRows.groups({
      notes: [
        SampleNotes.decision({
          author: SampleNotes.owner('dash'),
          answeredBy,
        }),
      ],
      area: null,
      now,
      viewerId,
    });

    expect(group?.rows[0]).toMatchObject(expected);
  });

  it('names an agent by the shared rule', () => {
    const [group] = ObjectiveNoteRows.groups({
      notes: [SampleNotes.problem()],
      area: null,
      now,
      viewerId,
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
            answeredBy: { userId: viewerId, name: 'Ada' },
          },
        }),
      ],
      area: null,
      now,
      viewerId,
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
      viewerId,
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
    const groups = ObjectiveNoteRows.groups({
      notes,
      area: 'prompt',
      now,
      viewerId,
    });

    expect(groups.map(({ key }) => key)).toEqual(['decision', 'problem']);
    expect(groups[1]?.rows.map(({ area }) => area)).toEqual(['prompt']);
  });

  it('shows every problem when no area is chosen', () => {
    const groups = ObjectiveNoteRows.groups({
      notes,
      area: null,
      now,
      viewerId,
    });

    expect(groups[1]?.rows).toHaveLength(2);
  });
});
