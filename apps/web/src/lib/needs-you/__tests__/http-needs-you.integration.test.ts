import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpNeedsYou } from '#lib/needs-you/http-needs-you.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { Wire } from '#lib/needs-you/__tests__/support/wire.ts';
import { QuestionClosedAnswerError } from '#lib/questions/answering/sending/question-closed-answer-error.ts';

const itemId = 'aaaaaaaa-0000-4000-8000-000000000001';
const questionId = 'c0000000-0000-4000-8000-000000000001';

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly response: () => Response;

  constructor(props: { response: () => Response }) {
    this.response = props.response;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.response();
  };
}

class Answering {
  static client(recording: RecordingFetch): HttpNeedsYou {
    return new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });
  }

  static async refusal(response: () => Response): Promise<Error | null> {
    return Answering.client(new RecordingFetch({ response }))
      .answer({ itemId, questionId, answers: [{ selected: ['Table'] }] })
      .then(
        () => null,
        (error: Error) => error,
      );
  }
}

describe('HttpNeedsYou answer', () => {
  it('posts the question id and one entry per question as JSON with credentials', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ payload: { questionId } }),
    });

    await Answering.client(recording).answer({
      itemId,
      questionId,
      answers: [
        { selected: ['Tool', 'Started'] },
        { selected: [], other: 'Both' },
      ],
    });

    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/mc/api/needs-you/${itemId}/answer`,
    );
    expect(recording.calls[0]?.init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        questionId,
        answers: [
          { selected: ['Tool', 'Started'] },
          { selected: [], other: 'Both' },
        ],
      }),
    });
  });
});

describe('HttpNeedsYou answer to a permission ask', () => {
  it('posts the decision beside the empty answers', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ payload: { questionId } }),
    });

    await Answering.client(recording).answer({
      itemId,
      questionId,
      answers: [],
      decision: { behavior: 'deny', note: 'Use staging.' },
    });

    expect(recording.calls[0]?.init?.body).toBe(
      JSON.stringify({
        questionId,
        answers: [],
        decision: { behavior: 'deny', note: 'Use staging.' },
      }),
    );
  });

  it('leaves the decision out of the answer to a question', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json({ payload: { questionId } }),
    });

    await Answering.client(recording).answer({
      itemId,
      questionId,
      answers: [{ selected: ['Table'] }],
    });

    expect(recording.calls[0]?.init?.body).toBe(
      JSON.stringify({ questionId, answers: [{ selected: ['Table'] }] }),
    );
  });
});

describe('HttpNeedsYou answer refused', () => {
  it('rejects with how the question ended when Mission Control answers 409', async () => {
    const closed = {
      outcome: 'answered',
      answeredIn: 'dash',
      answers: [{ question: 'Which layout?', selected: ['Cards'] }],
    };

    const error = await Answering.refusal(() =>
      Response.json(
        { statusCode: 409, code: 'QUESTION_CLOSED', closed },
        { status: 409 },
      ),
    );

    expect(error).toBeInstanceOf(QuestionClosedAnswerError);
    expect(error).toMatchObject({ closed });
  });

  it('rejects with Mission Control’s code for any other refusal', async () => {
    const error = await Answering.refusal(() =>
      Response.json({ code: 'QUESTION_NOT_FOUND' }, { status: 404 }),
    );

    expect(error).toBeInstanceOf(MissionControlError);
    expect(error).toMatchObject({ status: 404, code: 'QUESTION_NOT_FOUND' });
  });

  it('treats a 409 without how the question ended as any other refusal', async () => {
    const error = await Answering.refusal(() =>
      Response.json({ code: 'CONFLICT' }, { status: 409 }),
    );

    expect(error).toBeInstanceOf(MissionControlError);
    expect(error).toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  it('treats a refusal for want of a workspace as a refusal, not a closed question', async () => {
    const error = await Answering.refusal(() =>
      Response.json({ code: 'NO_ACTIVE_WORKSPACE' }, { status: 409 }),
    );

    expect(error).toBeInstanceOf(MissionControlError);
    expect(error).toMatchObject({ status: 409, code: 'NO_ACTIVE_WORKSPACE' });
  });
});

const question = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-11-27T12:00:00.000Z',
});

describe('HttpNeedsYou listing items', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000041',
    openedAt: '2026-11-27T12:05:00.000Z',
  });

  it('lists a card beside the other items, and skips an item of a kind it does not know', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({
            items: [
              { id: 'aaaaaaaa-0000-4000-8000-000000000042', kind: 'cake' },
              JSON.parse(Wire.frame(card)),
              JSON.parse(Wire.frame(question)),
            ],
          }),
      }).fetch,
    });

    const items = await needsYou.listOpen();

    expect(items).toEqual([card, question]);
    expect(warn).toHaveBeenCalledWith(
      'Skipped a Needs you item of the unknown kind "cake"',
    );
  });

  it('rejects the whole list when an item has no kind to judge it by', async () => {
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: new RecordingFetch({
        response: () => Response.json({ items: [{ id: 'x' }] }),
      }).fetch,
    });

    await expect(needsYou.listOpen()).rejects.toBeInstanceOf(ZodError);
  });
});

describe('HttpNeedsYou dismissing an artifact to look at', () => {
  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000041',
    openedAt: '2026-11-27T12:05:00.000Z',
  });

  it('dismisses a card with a POST to the item’s dismiss address and credentials', async () => {
    const recording = new RecordingFetch({
      response: () => Response.json(JSON.parse(Wire.frame(card))),
    });
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });

    await needsYou.dismissArtifactCard({ id: card.id });

    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/mc/api/needs-you/${card.id}/dismiss`,
    );
    expect(recording.calls[0]?.init?.method).toBe('POST');
    expect(recording.calls[0]?.init?.credentials).toBe('include');
  });

  it('rejects with Mission Control’s refusal when it refuses to dismiss a card', async () => {
    const needsYou = new HttpNeedsYou({
      baseUrl: 'https://api.example.test/mc',
      fetch: new RecordingFetch({
        response: () =>
          Response.json({ code: 'NEEDS_YOU_ITEM_NOT_FOUND' }, { status: 404 }),
      }).fetch,
    });

    await expect(
      needsYou.dismissArtifactCard({ id: card.id }),
    ).rejects.toMatchObject({ status: 404, code: 'NEEDS_YOU_ITEM_NOT_FOUND' });
  });
});
