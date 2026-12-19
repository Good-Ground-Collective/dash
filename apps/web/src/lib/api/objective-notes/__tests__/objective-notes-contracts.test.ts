import { describe, expect, it } from 'vitest';
import { objectiveNotesSchema } from '#lib/api/objective-notes/objective-notes-contracts.ts';

const agent = {
  kind: 'agent',
  reporterName: 'juniper',
  harness: 'claude-code',
  sessionId: 'session-1',
  agentId: null,
  agentType: null,
};

const owner = {
  kind: 'owner',
  answeredIn: 'terminal',
  questionId: '40000000-0000-4000-8000-000000000001',
};

const filed = {
  scope: { repository: 'acme/app', kind: 'epic', id: '41' },
  ticket: null,
  writtenAt: '2026-12-05T10:00:00.000Z',
  editedAt: null,
  author: agent,
  replacedBy: null,
  isNew: false,
};

const decision = {
  ...filed,
  noteId: '30000000-0000-4000-8000-000000000001',
  kind: 'decision',
  question: 'Which store?',
  choice: 'On disk',
};

const replacement = {
  noteId: '30000000-0000-4000-8000-000000000009',
  kind: 'decision',
  question: 'Which store?',
  choice: 'In memory',
  replaces: decision.noteId,
  writtenAt: '2026-12-06T10:00:00.000Z',
  author: owner,
};

const fixedProblem = {
  ...filed,
  noteId: '30000000-0000-4000-8000-000000000002',
  kind: 'problem',
  whatBroke: 'The hook timed out',
  tried: 'A longer timeout',
  fixed: true,
  area: 'tooling',
  isNew: true,
};

describe('objectiveNotesSchema', () => {
  it('needs the time Mission Control read the notes', () => {
    expect(
      objectiveNotesSchema.safeParse({ scope: filed.scope, notes: [] }).success,
    ).toBe(false);
  });

  it('reads replaced, fixed, new and owner notes as Mission Control sends them', () => {
    const read = objectiveNotesSchema.parse({
      scope: filed.scope,
      readAt: '2026-12-05T10:00:00.000Z',
      notes: [
        { ...decision, replacedBy: replacement },
        fixedProblem,
        { ...decision, noteId: replacement.noteId, author: owner },
      ],
    });

    expect(read.notes.map(({ kind }) => kind)).toEqual([
      'decision',
      'problem',
      'decision',
    ]);
    expect(read.notes[0]?.replacedBy?.author).toEqual(owner);
    expect(read.notes[1]).toMatchObject({ fixed: true, isNew: true });
    expect(read.notes[2]?.author).toEqual(owner);
  });

  it('needs no scope, ticket or edit time on a replacing note and drops them when sent', () => {
    const [bare, filedToo] = ['bare', 'filed'].map((form) =>
      objectiveNotesSchema.parse({
        scope: filed.scope,
        readAt: '2026-12-05T10:00:00.000Z',
        notes: [
          {
            ...decision,
            replacedBy:
              form === 'bare'
                ? replacement
                : {
                    ...replacement,
                    scope: filed.scope,
                    ticket: 'acme/app#1',
                    editedAt: null,
                  },
          },
        ],
      }),
    );

    expect(bare?.notes[0]?.replacedBy).toMatchObject({ choice: 'In memory' });
    expect(filedToo?.notes[0]?.replacedBy).toEqual(bare?.notes[0]?.replacedBy);
  });
});
