import { randomUUID } from 'node:crypto';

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

/** What naming a note to replace, and storing a handoff, does. */
export class ReplacementCases {
  static define(subject: MissionNoteRepositorySubject): void {
    ReplacementCases.refusesUnknownReplaces(subject);
    ReplacementCases.refusesReplacedReplaces(subject);
    ReplacementCases.replacesDecision(subject);
    ReplacementCases.replacesProblem(subject);
    ReplacementCases.keepsOneCurrentHandoff(subject);
  }

  private static refusesUnknownReplaces(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'refuses a replaces that names no current note',
      subject,
      async () => {
        const earlier = MissionNoteFixtures.draft('decision');
        const elsewhere = MissionNoteFixtures.draft('decision', {
          scopeId: '980',
        });
        const problem = MissionNoteFixtures.draft('problem');
        const owned = MissionNoteFixtures.draft('decision', {
          workspaceId: noteIds.otherWorkspace,
          reportedBy: noteIds.graceBench,
        });
        for (const stored of [earlier, elsewhere, problem, owned]) {
          await subject.repository().store(stored);
        }

        const results = await Promise.all(
          [randomUUID(), elsewhere.id, problem.id, owned.id].map((replaces) =>
            subject
              .repository()
              .store(MissionNoteFixtures.draft('decision', { replaces })),
          ),
        );

        expect(results).toEqual(
          Array.from({ length: 4 }, () => ({ kind: 'unknown-replaces' })),
        );
        expect(await subject.repository().listForScope(key)).toHaveLength(2);
      },
    );
  }

  private static refusesReplacedReplaces(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'refuses a replaces that names a note already replaced',
      subject,
      async () => {
        const first = MissionNoteFixtures.draft('problem');
        await subject.repository().store(first);
        await subject
          .repository()
          .store(MissionNoteFixtures.draft('problem', { replaces: first.id }));

        const again = await subject
          .repository()
          .store(MissionNoteFixtures.draft('problem', { replaces: first.id }));

        expect(again).toEqual({ kind: 'unknown-replaces' });
      },
    );
  }

  private static replacesDecision(subject: MissionNoteRepositorySubject): void {
    MissionNoteCaseSuite.case('replaces a decision', subject, async () => {
      const earlier = MissionNoteFixtures.draft('decision');
      await subject.repository().store(earlier);
      const later = MissionNoteFixtures.draft('decision', {
        replaces: earlier.id,
      });

      await subject.repository().store(later);

      const notes = await subject.repository().listForScope(key);
      expect(notes.find(({ id }) => id === earlier.id)?.replacedBy).toBe(
        later.id,
      );
      expect(notes.find(({ id }) => id === later.id)?.replacedBy).toBeNull();
    });
  }

  private static replacesProblem(subject: MissionNoteRepositorySubject): void {
    MissionNoteCaseSuite.case('replaces a problem', subject, async () => {
      const earlier = MissionNoteFixtures.draft('problem');
      await subject.repository().store(earlier);
      const later = MissionNoteFixtures.draft('problem', {
        replaces: earlier.id,
      });

      await subject.repository().store(later);

      expect(
        await subject
          .repository()
          .find({ workspaceId: foundingWorkspaceId, id: earlier.id }),
      ).toMatchObject({ replacedBy: later.id });
    });
  }

  private static keepsOneCurrentHandoff(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'keeps one current handoff',
      subject,
      async () => {
        const first = MissionNoteFixtures.draft('handoff');
        const second = MissionNoteFixtures.draft('handoff');
        const third = MissionNoteFixtures.draft('handoff');
        const otherScope = MissionNoteFixtures.draft('handoff', {
          scopeId: '980',
        });

        for (const draft of [first, second, third, otherScope]) {
          await subject.repository().store(draft);
        }

        const notes = await subject.repository().listForScope(key);
        const current = notes.filter(({ replacedBy }) => replacedBy === null);
        expect(current.map(({ id }) => id)).toEqual([third.id]);
        expect(notes.find(({ id }) => id === first.id)?.replacedBy).toBe(
          second.id,
        );
        expect(notes.find(({ id }) => id === second.id)?.replacedBy).toBe(
          third.id,
        );
        const elsewhere = await subject
          .repository()
          .listForScope({ ...key, scopeId: '980' });
        expect(elsewhere.map(({ replacedBy }) => replacedBy)).toEqual([null]);
      },
    );
  }
}
