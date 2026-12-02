import { describe, expect, it } from 'vitest';
import { HttpStatusStages } from '#lib/api/status-stages/status-stages.ts';
import { StatusStageFlow } from '#lib/status-stages/status-stage-flow.ts';

const connectionId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0003';
const target = {
  connectionId,
  scopeNodeId: 'PVT_launch',
  statusName: 'Ready for Refinement',
};
const lists = {
  lists: [
    {
      connectionId,
      provider: 'github',
      scopeNodeId: 'PVT_launch',
      title: 'Public launch',
      account: 'acme-labs',
      statuses: [
        {
          statusName: 'Ready for Refinement',
          defaultStage: 'todo',
          overrideStage: 'review',
        },
      ],
    },
  ],
};

interface Sent {
  url: string;
  method: string | undefined;
  body: string;
}

/** A flow over a Mission Control that answers every call with `answer`. */
class Harness {
  readonly sent: Sent[] = [];
  readonly flow: StatusStageFlow;

  constructor(props: { answer: () => Response }) {
    this.flow = new StatusStageFlow({
      stages: new HttpStatusStages({
        baseUrl: 'https://api.example.test',
        fetch: async (input, init) => {
          this.sent.push({
            url: String(input),
            method: init?.method,
            body: String(init?.body ?? ''),
          });
          return props.answer();
        },
      }),
    });
  }

  static lists(): Response {
    return Response.json(lists);
  }

  static failure(status: number, code: string): () => Response {
    return () => Response.json({ code }, { status });
  }
}

describe('StatusStageFlow reading and changing', () => {
  it('lists the statuses Mission Control has seen', async () => {
    const harness = new Harness({ answer: Harness.lists });

    expect(await harness.flow.load()).toEqual({ kind: 'lists', ...lists });
    expect(harness.sent).toEqual([
      {
        url: 'https://api.example.test/objectives/status-stages',
        method: 'GET',
        body: '',
      },
    ]);
  });

  it('puts a status in a stage with a PUT of the status and the stage', async () => {
    const harness = new Harness({ answer: Harness.lists });

    const outcome = await harness.flow.change({ ...target, stage: 'review' });

    expect(outcome).toEqual({ kind: 'lists', ...lists });
    expect(harness.sent).toEqual([
      {
        url: 'https://api.example.test/objectives/status-stages',
        method: 'PUT',
        body: JSON.stringify({ ...target, stage: 'review' }),
      },
    ]);
  });

  it('resets a status with a DELETE that names it in the query', async () => {
    const harness = new Harness({ answer: Harness.lists });

    await harness.flow.reset(target);

    expect(harness.sent).toEqual([
      {
        url: `https://api.example.test/objectives/status-stages?connectionId=${connectionId}&scopeNodeId=PVT_launch&statusName=Ready+for+Refinement`,
        method: 'DELETE',
        body: '',
      },
    ]);
  });
});

describe('StatusStageFlow refusals', () => {
  it('reports a signed-out session', async () => {
    const harness = new Harness({
      answer: Harness.failure(401, 'SIGN_IN_REQUIRED'),
    });

    expect(await harness.flow.load()).toEqual({ kind: 'signed-out' });
  });

  it('says which status could not be saved when Mission Control refuses the change', async () => {
    const harness = new Harness({
      answer: Harness.failure(404, 'STATUS_NOT_FOUND'),
    });

    expect(await harness.flow.change({ ...target, stage: 'done' })).toEqual({
      kind: 'problem',
      message:
        'Dash couldn’t save the stage for Ready for Refinement. Try again.',
    });
    expect(await harness.flow.reset(target)).toEqual({
      kind: 'problem',
      message: 'Dash couldn’t reset Ready for Refinement. Try again.',
    });
  });
});
