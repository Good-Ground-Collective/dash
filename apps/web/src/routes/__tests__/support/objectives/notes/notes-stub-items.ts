import type { ObjectiveNote } from '#lib/api/objective-notes/objective-notes-contracts.ts';
import { stubViewer } from '#support/stub-request.ts';

/** The epic the stub's notes are filed under. */
export const notesEpicId = 'E_passkeys';

/** The closed initiative whose notes still show. */
export const notesClosedInitiativeId = 'PVT_beta';

/** The scope key Mission Control files the passkeys epic's notes under. */
export const notesEpicScope = {
  repository: 'orchard/sync',
  kind: 'epic',
  id: '41',
} as const;

const closedScope = {
  repository: 'acme-labs',
  kind: 'initiative',
  id: '3',
} as const;

const agent = {
  kind: 'agent',
  reporterName: 'juniper',
  harness: 'claude-code',
  sessionId: 'session-1',
  agentId: null,
  agentType: 'otter',
} as const;

const filed = {
  ticket: null,
  editedAt: null,
  replacedBy: null,
  answeredBy: null,
} as const;

const answeredByViewer = { userId: stubViewer.id, name: stubViewer.name };

/**
 * The notes `ObjectivesNotesStub` starts from: the passkeys epic's, newest first, and one closed
 * initiative's.
 */
export class NotesStubItems {
  static epic(): ObjectiveNote[] {
    return [
      ...NotesStubItems.epicHandoffsAndProblems(),
      ...NotesStubItems.epicDecisions(),
      ...NotesStubItems.epicObservations(),
    ].sort((left, right) => right.writtenAt.localeCompare(left.writtenAt));
  }

  static closedInitiative(): ObjectiveNote[] {
    return [
      {
        ...filed,
        scope: closedScope,
        noteId: '30000000-0000-4000-8000-000000000021',
        kind: 'decision',
        question: 'Who joins the beta?',
        choice: 'The waitlist, in batches',
        writtenAt: '2026-11-20T09:00:00.000Z',
        author: NotesStubItems.owner('dash'),
        answeredBy: answeredByViewer,
        isNew: false,
      },
    ];
  }

  /** A note an agent just wrote for the passkeys epic. */
  static arrival(): ObjectiveNote {
    return {
      ...filed,
      scope: notesEpicScope,
      noteId: '30000000-0000-4000-8000-000000000031',
      kind: 'observation',
      note: 'Safari asks twice for a passkey',
      usefulWhen: 'Testing sign-in',
      writtenAt: new Date().toISOString(),
      author: agent,
      isNew: true,
    };
  }

  private static owner(answeredIn: 'dash' | 'terminal') {
    return {
      kind: 'owner',
      answeredIn,
      questionId: '40000000-0000-4000-8000-000000000001',
    } as const;
  }

  private static epicHandoffsAndProblems(): ObjectiveNote[] {
    const scope = notesEpicScope;
    return [
      {
        ...filed,
        scope,
        noteId: '30000000-0000-4000-8000-000000000001',
        kind: 'handoff',
        whereThingsStand: 'Two tickets are in review',
        next: 'Merge the first one',
        writtenAt: '2026-12-05T09:50:00.000Z',
        author: agent,
        isNew: true,
      },
      {
        ...filed,
        scope,
        noteId: '30000000-0000-4000-8000-000000000002',
        kind: 'problem',
        whatBroke: 'The sign-in hook timed out',
        tried: 'A longer timeout',
        fixed: false,
        area: 'tooling',
        writtenAt: '2026-12-05T09:40:00.000Z',
        author: agent,
        isNew: true,
      },
      {
        ...filed,
        scope,
        noteId: '30000000-0000-4000-8000-000000000003',
        kind: 'problem',
        whatBroke: 'The prompt asked for the wrong ticket',
        tried: 'Quoting the ticket id',
        fixed: true,
        area: 'prompt',
        writtenAt: '2026-12-05T09:30:00.000Z',
        author: agent,
        isNew: false,
      },
    ];
  }

  private static epicDecisions(): ObjectiveNote[] {
    const scope = notesEpicScope;
    return [
      {
        ...filed,
        scope,
        noteId: '30000000-0000-4000-8000-000000000004',
        kind: 'decision',
        question: 'How do people sign in?',
        choice: 'Passkeys only',
        reason: 'Passwords are the weak spot.',
        writtenAt: '2026-12-05T09:20:00.000Z',
        author: NotesStubItems.owner('dash'),
        answeredBy: answeredByViewer,
        isNew: false,
      },
      {
        ...filed,
        scope,
        noteId: '30000000-0000-4000-8000-000000000005',
        kind: 'decision',
        question: 'Where do recovery codes live?',
        choice: 'Hashed in the database',
        writtenAt: '2026-12-05T09:10:00.000Z',
        author: NotesStubItems.owner('terminal'),
        answeredBy: answeredByViewer,
        isNew: false,
      },
      {
        ...filed,
        scope,
        noteId: '30000000-0000-4000-8000-000000000006',
        kind: 'decision',
        question: 'How do people sign in?',
        choice: 'Passwords and passkeys',
        writtenAt: '2026-12-05T09:00:00.000Z',
        author: agent,
        isNew: false,
        replacedBy: {
          noteId: '30000000-0000-4000-8000-000000000004',
          kind: 'decision',
          question: 'How do people sign in?',
          choice: 'Passkeys only',
          reason: 'Passwords are the weak spot.',
          writtenAt: '2026-12-05T09:20:00.000Z',
          author: NotesStubItems.owner('dash'),
          answeredBy: answeredByViewer,
        },
      },
    ];
  }

  private static epicObservations(): ObjectiveNote[] {
    return [
      {
        ...filed,
        scope: notesEpicScope,
        noteId: '30000000-0000-4000-8000-000000000007',
        kind: 'observation',
        note: 'Cold builds take four minutes',
        usefulWhen: 'Planning a wave',
        ticket: 'orchard/sync#41',
        writtenAt: '2026-12-05T08:50:00.000Z',
        author: agent,
        isNew: false,
      },
    ];
  }
}
