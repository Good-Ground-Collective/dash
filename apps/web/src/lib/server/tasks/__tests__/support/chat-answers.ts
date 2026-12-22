import {
  benches,
  thread,
  threadId,
  type TaskVisit,
} from '#lib/server/tasks/__tests__/support/task-visit.ts';

/** What Mission Control answers for a chat task: the thread, the chat with one open question, and a transcript of one owner line. */
export class ChatAnswers {
  static of(props: { task: { id: string } }): TaskVisit['props']['answers'] {
    const { id } = props.task;
    return {
      ...benches,
      [`/api/tasks/threads/${threadId}`]: {
        status: 200,
        body: { thread, tasks: [props.task] },
      },
      [`/api/tasks/${id}`]: {
        status: 200,
        body: {
          ...props.task,
          interruptRequestedAt: null,
          imagesAvailable: true,
          openQuestions: [{ questionId: 'q1', needsYouItemId: null }],
        },
      },
      [`/api/tasks/${id}/transcript?afterSeq=0`]: {
        status: 200,
        body: {
          entries: [
            {
              id: '40000000-0000-4000-8000-000000000001',
              seq: 1,
              role: 'owner',
              text: 'Hello',
              toolName: null,
              imageIds: [],
              createdAt: '2026-12-05T10:00:00.000Z',
            },
          ],
          nextAfterSeq: null,
        },
      },
    };
  }
}
