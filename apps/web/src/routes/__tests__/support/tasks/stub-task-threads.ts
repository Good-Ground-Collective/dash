import { randomUUID } from 'node:crypto';
import { atticId, studioMacId } from './stub-task-benches.ts';

export type StubTaskState =
  'queued' | 'running' | 'waiting_on_you' | 'done' | 'failed' | 'cancelled';

export interface StubTask {
  id: string;
  threadId: string;
  benchId: string;
  benchName: string;
  question: string;
  state: StubTaskState;
  waitingFor: 'claude_token' | null;
  failureReason: string | null;
  failureMessage: string | null;
  questionId: string | null;
  queuedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  cancelRequestedAt: string | null;
  resultArtifactId: string | null;
  costUsd: number | null;
  network?: 'local';
}

export interface StubThread {
  id: string;
  title: string;
  status: 'open' | 'answered';
  createdAt: string;
  updatedAt: string;
  answeredAt: string | null;
}

export const importerThreadId = '20000000-0000-4000-8000-000000000001';
export const archiveThreadId = '20000000-0000-4000-8000-000000000002';
export const atticThreadId = '20000000-0000-4000-8000-000000000003';
export const tokenWaitThreadId = '20000000-0000-4000-8000-000000000004';

export interface StubTaskSeed {
  threads: StubThread[];
  tasks: StubTask[];
}

/** The threads the stub starts with, oldest task first inside each thread, and a task newly queued in one. */
export class StubTaskThreads {
  /** A task just queued to a bench at `queuedAt`, in a thread. */
  static queued(props: {
    thread: StubThread;
    question: string;
    benchId: string;
    benchName: string;
    queuedAt: string;
    network?: 'local';
  }): StubTask {
    const task: StubTask = {
      id: randomUUID(),
      threadId: props.thread.id,
      benchId: props.benchId,
      benchName: props.benchName,
      question: props.question,
      state: 'queued',
      waitingFor: null,
      failureReason: null,
      failureMessage: null,
      questionId: null,
      queuedAt: props.queuedAt,
      startedAt: null,
      endedAt: null,
      cancelRequestedAt: null,
      resultArtifactId: null,
      costUsd: null,
    };
    return props.network === undefined
      ? task
      : { ...task, network: props.network };
  }

  static seed(): StubTaskSeed {
    return {
      threads: [
        StubTaskThreads.thread(
          importerThreadId,
          'Which queue should the importer use?',
          StubTaskThreads.at(30),
        ),
        StubTaskThreads.thread(
          archiveThreadId,
          'How are the archives stored?',
          StubTaskThreads.at(10),
          true,
        ),
        StubTaskThreads.thread(
          atticThreadId,
          'What is in the attic bench’s clone?',
          StubTaskThreads.at(20),
        ),
        StubTaskThreads.thread(
          tokenWaitThreadId,
          'Which index does the nightly report need?',
          StubTaskThreads.at(15),
        ),
      ],
      tasks: [
        ...StubTaskThreads.importerTasks(),
        ...StubTaskThreads.otherTasks(),
      ],
    };
  }

  private static importerTasks(): StubTask[] {
    const at = StubTaskThreads.at;
    return [
      {
        ...StubTaskThreads.base(),
        id: '10000000-0000-4000-8000-000000000001',
        threadId: importerThreadId,
        question: 'Which queue should the importer use?',
        state: 'done',
        queuedAt: at(0),
        startedAt: at(1),
        endedAt: at(5),
        resultArtifactId: 'artifact-importer-queue',
        costUsd: 0.42,
      },
      {
        ...StubTaskThreads.base(),
        id: '10000000-0000-4000-8000-000000000002',
        threadId: importerThreadId,
        question: 'And what does it cost to run?',
        state: 'waiting_on_you',
        queuedAt: at(25),
        startedAt: at(26),
        questionId: 'permission-question-1',
      },
    ];
  }

  private static otherTasks(): StubTask[] {
    const at = StubTaskThreads.at;
    return [
      {
        ...StubTaskThreads.base(),
        id: '10000000-0000-4000-8000-000000000003',
        threadId: archiveThreadId,
        question: 'How are the archives stored?',
        state: 'done',
        queuedAt: at(2),
        startedAt: at(3),
        endedAt: at(9),
      },
      {
        ...StubTaskThreads.base(),
        id: '10000000-0000-4000-8000-000000000005',
        threadId: tokenWaitThreadId,
        question: 'Which index does the nightly report need?',
        state: 'queued',
        waitingFor: 'claude_token',
        queuedAt: at(15),
      },
      {
        ...StubTaskThreads.base(),
        id: '10000000-0000-4000-8000-000000000004',
        threadId: atticThreadId,
        benchId: atticId,
        benchName: 'Attic',
        question: 'What is in the attic bench’s clone?',
        state: 'queued',
        queuedAt: at(20),
      },
    ];
  }

  private static base() {
    return {
      benchId: studioMacId,
      benchName: 'Studio Mac',
      waitingFor: null,
      failureReason: null,
      failureMessage: null,
      questionId: null,
      startedAt: null,
      endedAt: null,
      cancelRequestedAt: null,
      resultArtifactId: null,
      costUsd: null,
    };
  }

  private static at(minute: number): string {
    return new Date(Date.UTC(2026, 11, 5, 10, minute)).toISOString();
  }

  private static thread(
    id: string,
    title: string,
    updatedAt: string,
    answered = false,
  ): StubThread {
    return {
      id,
      title,
      status: answered ? 'answered' : 'open',
      createdAt: updatedAt,
      updatedAt,
      answeredAt: answered ? updatedAt : null,
    };
  }
}
