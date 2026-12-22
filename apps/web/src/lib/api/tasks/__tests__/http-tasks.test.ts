import { describe, expect, it } from 'vitest';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';

const threadId = '20000000-0000-4000-8000-000000000001';
const thread = {
  id: threadId,
  title: 'Which queue?',
  status: 'open',
  createdAt: '2026-12-05T10:00:00.000Z',
  updatedAt: '2026-12-05T10:00:00.000Z',
  answeredAt: null,
};

interface Sent {
  url: string;
  method: string;
  body: unknown;
}

interface Answer {
  status: number;
  body: unknown;
}

/** An `HttpTasks` over a fetch that records what was sent and answers with `answer`. */
class Recorded {
  readonly sent: Sent[] = [];
  readonly client: HttpTasks;

  constructor(props: { answer: Answer }) {
    this.client = new HttpTasks({
      baseUrl: 'https://api.example.test',
      fetch: async (input, init) => {
        const text = await new Response(init?.body ?? null).text();
        this.sent.push({
          url: String(input),
          method: init?.method ?? 'GET',
          body: text === '' ? null : JSON.parse(text),
        });
        return Response.json(props.answer.body, {
          status: props.answer.status,
        });
      },
    });
  }
}

describe('HttpTasks.ask', () => {
  it('sends the objective the question is about', async () => {
    const recorded = new Recorded({
      answer: {
        status: 201,
        body: { thread, task: SampleTasks.task({ threadId }) },
      },
    });

    await recorded.client.ask({ question: 'Which queue?', objectiveId: 'E_1' });

    expect(recorded.sent).toEqual([
      {
        url: 'https://api.example.test/api/tasks',
        method: 'POST',
        body: { question: 'Which queue?', objectiveId: 'E_1' },
      },
    ]);
  });
});

describe('HttpTasks.objectiveThreads', () => {
  it('reads the threads linked to the objective, with its id encoded in the path', async () => {
    const task = SampleTasks.task({
      state: 'done',
      resultArtifactId: 'artifact-1',
    });
    const recorded = new Recorded({
      answer: {
        status: 200,
        body: { threads: [{ ...thread, latestTask: task }] },
      },
    });

    const threads = await recorded.client.objectiveThreads({
      objectiveId: 'PVT/launch 1',
    });

    expect(recorded.sent[0]).toMatchObject({
      url: 'https://api.example.test/objectives/PVT%2Flaunch%201/tasks',
      method: 'GET',
    });
    expect(threads.map((item) => item.latestTask?.resultArtifactId)).toEqual([
      'artifact-1',
    ]);
  });
});
