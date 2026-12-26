import { expect } from 'vitest';

import {
  MissionNoteCaseSuite,
  type MissionNoteRepositorySubject,
} from '#src/memory/__tests__/support/cases/mission-note-case-suite.ts';
import {
  MissionNoteFixtures,
  noteIds,
} from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const key = {
  workspaceId: foundingWorkspaceId,
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '979',
} as const;

/** What storing a note, and storing it again, does. */
export class StoreCases {
  static define(subject: MissionNoteRepositorySubject): void {
    StoreCases.storesUnderScopeKey(subject);
    StoreCases.answersDuplicate(subject);
    StoreCases.answersIdInUse(subject);
    StoreCases.limitsObservations(subject);
    StoreCases.limitsTicketlessObservations(subject);
    StoreCases.survivesKeyDeletion(subject);
  }

  private static storesUnderScopeKey(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'stores a note under its scope key',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('decision', {
          ticketRef: 'example/widgets#12',
        });

        const stored = await subject.repository().store(draft);

        expect(stored).toMatchObject({
          kind: 'created',
          note: { id: draft.id, ...key, ticketRef: 'example/widgets#12' },
        });
        expect(await subject.repository().listForScope(key)).toHaveLength(1);
        expect(
          await subject.repository().listForScope({ ...key, scopeId: '980' }),
        ).toEqual([]);
        expect(
          await subject
            .repository()
            .listForScope({ ...key, workspaceId: noteIds.otherWorkspace }),
        ).toEqual([]);
      },
    );
  }

  private static answersDuplicate(subject: MissionNoteRepositorySubject): void {
    MissionNoteCaseSuite.case(
      'answers duplicate for the same id',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('problem');
        await subject.repository().store(draft);

        const again = await subject.repository().store(draft);

        expect(again).toMatchObject({
          kind: 'duplicate',
          note: { id: draft.id },
        });
        expect(await subject.repository().listForScope(key)).toHaveLength(1);
      },
    );
  }

  private static answersIdInUse(subject: MissionNoteRepositorySubject): void {
    MissionNoteCaseSuite.case(
      'answers id-in-use for an id another workspace stored',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('problem');
        await subject.repository().store(draft);

        const taken = await subject
          .repository()
          .store({ ...draft, workspaceId: noteIds.otherWorkspace });

        expect(taken).toEqual({ kind: 'id-in-use' });
      },
    );
  }

  private static limitsObservations(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'refuses a fourth observation on a ticket',
      subject,
      async () => {
        const ticketRef = 'example/widgets#12';
        for (let count = 0; count < 3; count += 1) {
          await subject
            .repository()
            .store(MissionNoteFixtures.draft('observation', { ticketRef }));
        }

        const fourth = await subject
          .repository()
          .store(MissionNoteFixtures.draft('observation', { ticketRef }));
        const otherTicket = await subject.repository().store(
          MissionNoteFixtures.draft('observation', {
            ticketRef: 'example/widgets#13',
          }),
        );
        const noTicket = await subject
          .repository()
          .store(MissionNoteFixtures.draft('observation'));

        expect(fourth).toEqual({ kind: 'observation-limit' });
        expect(otherTicket.kind).toBe('created');
        expect(noTicket.kind).toBe('created');
        expect(await subject.repository().listForScope(key)).toHaveLength(5);
      },
    );
  }

  private static limitsTicketlessObservations(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'refuses a fourth observation with no ticket',
      subject,
      async () => {
        for (let count = 0; count < 3; count += 1) {
          await subject
            .repository()
            .store(MissionNoteFixtures.draft('observation'));
        }

        const fourth = await subject
          .repository()
          .store(MissionNoteFixtures.draft('observation'));

        expect(fourth).toEqual({ kind: 'observation-limit' });
        expect(await subject.repository().listForScope(key)).toHaveLength(3);
      },
    );
  }

  private static survivesKeyDeletion(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'keeps a note when its key is deleted',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('observation');
        await subject.repository().store(draft);

        await subject.deleteKey(noteIds.deskBench);

        expect(
          await subject
            .repository()
            .find({ workspaceId: foundingWorkspaceId, id: draft.id }),
        ).toMatchObject({ id: draft.id, reportedBy: null });
      },
    );
  }
}
