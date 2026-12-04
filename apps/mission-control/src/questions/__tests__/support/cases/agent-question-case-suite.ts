import { it, vi } from 'vitest';

import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

/** One repository under test, and how to start each test from an empty store. */
export interface AgentQuestionRepositorySubject {
  label: string;
  skip: boolean;
  repository(): AgentQuestionRepository;
  reset(): Promise<void>;
  needsYouItemId(): Promise<string>;
}

/** Registers a behavioural case that starts from an empty store, and is skipped when the subject has no database. */
export class AgentQuestionCaseSuite {
  static case(
    title: string,
    subject: AgentQuestionRepositorySubject,
    body: (repository: () => AgentQuestionRepository) => Promise<void>,
  ): void {
    it.skipIf(subject.skip)(`${subject.label}: ${title}`, async () => {
      await subject.reset();
      try {
        await body(() => subject.repository());
      } finally {
        vi.useRealTimers();
      }
    });
  }
}
