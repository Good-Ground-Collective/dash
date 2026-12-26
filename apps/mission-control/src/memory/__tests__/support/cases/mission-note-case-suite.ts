import { it } from 'vitest';

import type { MissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';

/** One repository under test, and how to start each test from an empty store. */
export interface MissionNoteRepositorySubject {
  label: string;
  skip: boolean;
  repository(): MissionNoteRepository;
  reset(): Promise<void>;
  deleteKey(principalId: string): Promise<void>;
  removePerson(userId: string): Promise<void>;
}

/** Registers a behavioural case that starts from an empty store, and is skipped when the subject has no database. */
export class MissionNoteCaseSuite {
  static case(
    title: string,
    subject: MissionNoteRepositorySubject,
    body: (subject: MissionNoteRepositorySubject) => Promise<void>,
  ): void {
    it.skipIf(subject.skip)(`${subject.label}: ${title}`, async () => {
      await subject.reset();
      await body(subject);
    });
  }
}
