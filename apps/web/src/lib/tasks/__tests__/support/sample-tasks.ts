import type { ResearchTask } from '#lib/api/tasks/task-contracts.ts';

/** Tasks for tests: a queued task on Studio Mac, with any field changed by `changes`. */
export class SampleTasks {
  static task(changes: Partial<ResearchTask> = {}): ResearchTask {
    return {
      id: '10000000-0000-4000-8000-000000000001',
      threadId: '20000000-0000-4000-8000-000000000001',
      benchId: '30000000-0000-4000-8000-000000000001',
      benchName: 'Studio Mac',
      waitingForBench: false,
      waitingFor: null,
      kind: 'research',
      question: 'Which queue should the importer use?',
      state: 'queued',
      failureReason: null,
      failureMessage: null,
      questionId: null,
      queuedAt: '2026-12-05T10:00:00.000Z',
      startedAt: null,
      endedAt: null,
      cancelRequestedAt: null,
      resultArtifactId: null,
      costUsd: null,
      network: 'internet',
      ...changes,
    };
  }
}
