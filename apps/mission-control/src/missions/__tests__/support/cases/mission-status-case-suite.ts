import { it } from 'vitest';

import type { MissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';

/** One repository under test, and how to start each test from an empty store. */
export interface MissionStatusRepositorySubject {
  label: string;
  skip: boolean;
  repository(): MissionStatusRepository;
  reset(): Promise<void>;
}

/** Registers a behavioural case that starts from an empty store, and is skipped when the subject has no database. */
export class MissionStatusCaseSuite {
  static case(
    title: string,
    subject: MissionStatusRepositorySubject,
    body: (repository: () => MissionStatusRepository) => Promise<void>,
  ): void {
    it.skipIf(subject.skip)(`${subject.label}: ${title}`, async () => {
      await subject.reset();
      await body(() => subject.repository());
    });
  }
}
