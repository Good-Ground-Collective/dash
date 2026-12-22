export const threadId = '20000000-0000-4000-8000-000000000001';
export const benchId = '30000000-0000-4000-8000-000000000001';
const viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};
export const thread = {
  id: threadId,
  title: 'Which queue?',
  status: 'open',
  createdAt: '2026-12-05T10:00:00.000Z',
  updatedAt: '2026-12-05T10:00:00.000Z',
  answeredAt: null,
};

/** One page load, with Mission Control answering each path from `answers` and the person signed in unless `signedOut`. */
export class TaskVisit {
  readonly asked: string[] = [];

  constructor(
    private readonly props: {
      path: string;
      answers: Record<string, { status: number; body: object }>;
      signedOut?: boolean;
    },
  ) {}

  get event() {
    const url = new URL(this.props.path, 'https://dash.example.test');
    return {
      url,
      params: { id: threadId },
      parent: async () => ({
        viewer: this.props.signedOut === true ? null : viewer,
        recoveryCodes: null,
      }),
      fetch: async (input: URL | RequestInfo) => {
        const asked = new URL(String(input));
        const key = `${asked.pathname}${asked.search}`;
        this.asked.push(key);
        const answer = this.props.answers[key];
        return answer === undefined
          ? Response.json({ code: 'NOT_STUBBED' }, { status: 500 })
          : Response.json(answer.body, { status: answer.status });
      },
    };
  }
}

export const benches = {
  '/api/tasks/benches': {
    status: 200,
    body: {
      benches: [
        {
          benchId,
          name: 'Studio Mac',
          online: false,
          allowed: true,
          ready: true,
          reason: null,
        },
      ],
    },
  },
  '/api/tasks/settings': { status: 200, body: { defaultBenchId: benchId } },
};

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
