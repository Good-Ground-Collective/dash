import { describe, expect, it } from 'vitest';
import { ObjectiveNoteArea } from '#lib/objectives/notes/objective-note-area.ts';
import { SampleNotes } from './support/sample-notes.ts';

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

describe('ObjectiveNoteArea', () => {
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
