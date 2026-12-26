import { expect, vi } from 'vitest';

import {
  MissionNoteCaseSuite,
  type MissionNoteRepositorySubject,
} from '#src/memory/__tests__/support/cases/mission-note-case-suite.ts';
import {
  MissionNoteFixtures,
  noteIds,
} from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { ObjectiveNoteViews } from '#src/memory/services/objective-notes/objective-note-views.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const key = {
  workspaceId: foundingWorkspaceId,
  repository: 'example/widgets',
  scopeKind: 'epic',
  scopeId: '979',
} as const;

/** What a member's reading, editing and deleting of notes does. */
export class ManagementCases {
  static define(subject: MissionNoteRepositorySubject): void {
    ManagementCases.stampsReceivedAt(subject);
    ManagementCases.stampsFromOneClock(subject);
    ManagementCases.listsReplacedAndFixed(subject);
    ManagementCases.editsKeepingAuthor(subject);
    ManagementCases.refusesEditOfAnotherWorkspacesNote(subject);
    ManagementCases.deleteBringsBackReplaced(subject);
    ManagementCases.deleteHandsOverToLaterNote(subject);
    ManagementCases.refusesDeleteOfAnotherWorkspacesNote(subject);
  }

  private static stampsReceivedAt(subject: MissionNoteRepositorySubject): void {
    MissionNoteCaseSuite.case(
      'stamps receivedAt with the time of intake, apart from writtenAt',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('decision', {
          writtenAt: new Date('2020-01-01T00:00:00Z'),
        });
        const before = Date.now();

        const stored = await subject.repository().store(draft);

        const after = Date.now();
        if (stored.kind !== 'created') {
          throw new Error(`The note was ${stored.kind}`);
        }
        const tolerance = 60_000;
        expect(stored.note.writtenAt).toEqual(draft.writtenAt);
        expect(stored.note.receivedAt.getTime()).toBeGreaterThanOrEqual(
          before - tolerance,
        );
        expect(stored.note.receivedAt.getTime()).toBeLessThanOrEqual(
          after + tolerance,
        );
        const found = await subject
          .repository()
          .find({ workspaceId: foundingWorkspaceId, id: draft.id });
        expect(found?.receivedAt).toEqual(stored.note.receivedAt);
      },
    );
  }

  private static stampsFromOneClock(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'a note stored after a sighting is new, by the same clock as the sighting',
      subject,
      async () => {
        const start = new Date('2040-01-01T00:00:00Z');
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
          vi.setSystemTime(start);
          const first = MissionNoteFixtures.draft('decision');
          await subject.repository().store(first);
          const seenAt = new Date();
          const mark = { resumedAt: start, seenAt };

          vi.setSystemTime(new Date(start.getTime() + 1000));
          const second = MissionNoteFixtures.draft('decision');
          await subject.repository().store(second);
          vi.setSystemTime(new Date(start.getTime() + 2000));
          const fromQuestion = {
            ...MissionNoteFixtures.draft('decision'),
            kind: 'decision',
            questionId: crypto.randomUUID(),
            questionIndex: 0,
          } as const;
          await subject.repository().insertFromQuestion(fromQuestion);

          for (const id of [second.id, fromQuestion.id]) {
            const record = await subject
              .repository()
              .find({ workspaceId: foundingWorkspaceId, id });
            if (record === null) {
              throw new Error('The note was not stored');
            }
            expect(record.receivedAt.getTime()).toBeGreaterThan(
              seenAt.getTime(),
            );
            expect(ObjectiveNoteViews.isNew({ record, mark })).toBe(true);
          }
        } finally {
          vi.useRealTimers();
        }
      },
    );
  }

  private static listsReplacedAndFixed(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'lists replaced and fixed notes, newest first',
      subject,
      async () => {
        const earlier = MissionNoteFixtures.draft('decision', {
          writtenAt: new Date('2026-12-05T09:00:00Z'),
        });
        const later = MissionNoteFixtures.draft('decision', {
          replaces: earlier.id,
          writtenAt: new Date('2026-12-05T10:00:00Z'),
        });
        const fixed = MissionNoteFixtures.draft('problem', {
          fields: {
            whatBroke: 'Hung',
            tried: 'Reinstall',
            fixed: true,
            area: 'tooling',
          },
          writtenAt: new Date('2026-12-05T11:00:00Z'),
        });
        for (const draft of [earlier, later, fixed]) {
          await subject.repository().store(draft);
        }

        const listed = await subject.repository().listNewestFirst(key);

        expect(listed.map(({ id }) => id)).toEqual([
          fixed.id,
          later.id,
          earlier.id,
        ]);
        expect(listed[2]).toMatchObject({ replacedBy: later.id });
        expect(listed[0]?.fields).toMatchObject({ fixed: true });
      },
    );
  }

  private static editsKeepingAuthor(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'edit keeps the author and sets editedAt',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('decision');
        await subject.repository().store(draft);
        const editedAt = new Date('2026-12-06T08:00:00Z');

        const edited = await subject.repository().edit({
          workspaceId: foundingWorkspaceId,
          id: draft.id,
          fields: { choice: 'On disk' },
          editedAt,
        });

        expect(edited).toMatchObject({
          id: draft.id,
          author: draft.author,
          reportedBy: draft.reportedBy,
          writtenAt: draft.writtenAt,
          editedAt,
          fields: { question: 'Which store?', choice: 'On disk' },
        });
        expect(
          await subject
            .repository()
            .find({ workspaceId: foundingWorkspaceId, id: draft.id }),
        ).toMatchObject({ editedAt, fields: { choice: 'On disk' } });
      },
    );
  }

  private static refusesEditOfAnotherWorkspacesNote(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'edit answers null for a note of another workspace',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('decision');
        await subject.repository().store(draft);

        const edited = await subject.repository().edit({
          workspaceId: noteIds.otherWorkspace,
          id: draft.id,
          fields: { choice: 'On disk' },
          editedAt: new Date(),
        });

        expect(edited).toBeNull();
        expect(
          await subject
            .repository()
            .find({ workspaceId: foundingWorkspaceId, id: draft.id }),
        ).toMatchObject({ editedAt: null, fields: { choice: 'In memory' } });
      },
    );
  }

  private static deleteBringsBackReplaced(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'delete brings back the replaced note',
      subject,
      async () => {
        const earlier = MissionNoteFixtures.draft('handoff');
        await subject.repository().store(earlier);
        const later = MissionNoteFixtures.draft('handoff');
        await subject.repository().store(later);

        const deleted = await subject
          .repository()
          .delete({ workspaceId: foundingWorkspaceId, id: later.id });

        expect(deleted).toBe(true);
        const listed = await subject.repository().listNewestFirst(key);
        expect(listed.map(({ id, replacedBy }) => [id, replacedBy])).toEqual([
          [earlier.id, null],
        ]);
      },
    );
  }

  private static deleteHandsOverToLaterNote(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'deleting a replaced note leaves the one before it replaced by the one after',
      subject,
      async () => {
        const first = MissionNoteFixtures.draft('handoff');
        const second = MissionNoteFixtures.draft('handoff');
        const third = MissionNoteFixtures.draft('handoff');
        for (const draft of [first, second, third]) {
          await subject.repository().store(draft);
        }

        await subject
          .repository()
          .delete({ workspaceId: foundingWorkspaceId, id: second.id });

        const listed = await subject.repository().listNewestFirst(key);
        expect(
          listed.map(({ id, replacedBy }) => [id, replacedBy]).toSorted(),
        ).toEqual(
          [
            [first.id, third.id],
            [third.id, null],
          ].toSorted(),
        );
      },
    );
  }

  private static refusesDeleteOfAnotherWorkspacesNote(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'delete answers false for a note of another workspace',
      subject,
      async () => {
        const draft = MissionNoteFixtures.draft('observation');
        await subject.repository().store(draft);

        const deleted = await subject
          .repository()
          .delete({ workspaceId: noteIds.otherWorkspace, id: draft.id });

        expect(deleted).toBe(false);
        expect(await subject.repository().listNewestFirst(key)).toHaveLength(1);
      },
    );
  }
}
