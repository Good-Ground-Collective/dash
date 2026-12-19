import {
  type ObjectiveNote,
  objectiveNoteSchema,
} from '#lib/api/objective-notes/objective-notes-contracts.ts';

type Overrides<Kind extends ObjectiveNote['kind']> = Partial<
  Extract<ObjectiveNote, { kind: Kind }>
>;

const scope = { repository: 'acme/app', kind: 'epic', id: '41' } as const;

const agent = {
  kind: 'agent',
  reporterName: 'juniper',
  harness: 'claude-code',
  sessionId: 'session-1',
  agentId: null,
  agentType: null,
} as const;

const base = {
  scope,
  ticket: null,
  writtenAt: '2026-12-05T10:00:00.000Z',
  editedAt: null,
  replacedBy: null,
  isNew: false,
} as const;

/** Made-up notes of the four kinds, written by an agent or answered by the owner. */
export class SampleNotes {
  static decision(overrides: Overrides<'decision'> = {}): ObjectiveNote {
    return objectiveNoteSchema.parse({
      ...base,
      noteId: '30000000-0000-4000-8000-000000000001',
      kind: 'decision',
      question: 'Which store?',
      choice: 'On disk',
      reason: 'It survives a restart.',
      author: agent,
      ...overrides,
    });
  }

  static problem(overrides: Overrides<'problem'> = {}): ObjectiveNote {
    return objectiveNoteSchema.parse({
      ...base,
      noteId: '30000000-0000-4000-8000-000000000002',
      kind: 'problem',
      whatBroke: 'The hook timed out',
      tried: 'A longer timeout',
      fixed: false,
      area: 'tooling',
      author: agent,
      ...overrides,
    });
  }

  static observation(overrides: Overrides<'observation'> = {}): ObjectiveNote {
    return objectiveNoteSchema.parse({
      ...base,
      noteId: '30000000-0000-4000-8000-000000000003',
      kind: 'observation',
      note: 'The build is slow on cold caches',
      usefulWhen: 'Planning a wave',
      author: agent,
      ...overrides,
    });
  }

  static handoff(overrides: Overrides<'handoff'> = {}): ObjectiveNote {
    return objectiveNoteSchema.parse({
      ...base,
      noteId: '30000000-0000-4000-8000-000000000004',
      kind: 'handoff',
      whereThingsStand: 'Two tickets are in review',
      next: 'Merge the first',
      author: agent,
      ...overrides,
    });
  }

  /** The author of a note the owner gave by answering a question in `answeredIn`. */
  static owner(answeredIn: 'dash' | 'terminal'): ObjectiveNote['author'] {
    return {
      kind: 'owner',
      answeredIn,
      questionId: '40000000-0000-4000-8000-000000000001',
    };
  }
}
