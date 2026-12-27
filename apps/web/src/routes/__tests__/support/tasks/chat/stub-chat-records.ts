import { studioMacId } from '#support/tasks/stub-task-benches.ts';
import { chatTaskId, chatThreadId } from '#support/tasks/stub-task-chat.ts';

export interface StubEntry {
  id: string;
  seq: number;
  role: 'owner' | 'agent' | 'tool';
  text: string;
  toolName: string | null;
  imageIds: string[];
  createdAt: string;
  author?: { userId: string; name: string };
  deliveredAt: string | null;
}

/** The stub chat's thread and task as Mission Control serves them. */
export class StubChatRecords {
  static thread() {
    return {
      id: chatThreadId,
      title: 'Why is the importer slow?',
      status: 'open',
      createdAt: StubChatRecords.at(0),
      updatedAt: StubChatRecords.at(1),
      answeredAt: null,
    };
  }

  static task(props: {
    state: string;
    waitingFor: string | null;
    waitingForBench: string | null;
  }) {
    return {
      id: chatTaskId,
      threadId: chatThreadId,
      benchId: studioMacId,
      benchName: props.waitingForBench ?? 'Studio Mac',
      waitingForBench:
        props.state === 'queued' && props.waitingForBench !== null,
      kind: 'chat',
      question: 'Why is the importer slow?',
      state: props.state,
      waitingFor: props.state === 'queued' ? props.waitingFor : null,
      failureReason: null,
      failureMessage: null,
      questionId: null,
      queuedAt: StubChatRecords.at(0),
      startedAt: StubChatRecords.at(1),
      endedAt: null,
      cancelRequestedAt: null,
      resultArtifactId: null,
      costUsd: null,
    };
  }

  /** The time `minute` minutes into the chat. */
  static at(minute: number): string {
    return new Date(Date.UTC(2026, 11, 6, 9, minute)).toISOString();
  }
}
