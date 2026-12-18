import { expect } from 'vitest';

import {
  MissionNoteCaseSuite,
  type MissionNoteRepositorySubject,
} from '#src/memory/__tests__/support/cases/mission-note-case-suite.ts';
import { MissionNoteFixtures } from '#src/memory/__tests__/support/mission-note-fixtures.ts';

/** What storing a decision made from an answered question does. */
export class QuestionCases {
  static define(subject: MissionNoteRepositorySubject): void {
    QuestionCases.storesOncePerQuestionPart(subject);
  }

  private static storesOncePerQuestionPart(
    subject: MissionNoteRepositorySubject,
  ): void {
    MissionNoteCaseSuite.case(
      'stores a decision once for each question part',
      subject,
      async () => {
        const questionId = crypto.randomUUID();
        const first = {
          ...MissionNoteFixtures.draft('decision'),
          kind: 'decision',
          questionId,
          questionIndex: 0,
        } as const;

        const stored = await subject.repository().insertFromQuestion(first);
        const again = await subject
          .repository()
          .insertFromQuestion({ ...first, id: crypto.randomUUID() });
        const other = await subject.repository().insertFromQuestion({
          ...first,
          id: crypto.randomUUID(),
          questionIndex: 1,
        });

        expect(stored).toMatchObject({ id: first.id, questionId });
        expect(again).toBeNull();
        expect(other).toMatchObject({ questionIndex: 1 });
      },
    );
  }
}
