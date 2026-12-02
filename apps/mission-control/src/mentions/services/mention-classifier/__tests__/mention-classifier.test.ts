import { describe, expect, it } from 'vitest';

import {
  FakeDecisionsApi,
  recordedDecision,
} from '#src/mentions/__tests__/support/classification/fake-decisions-api.ts';
import { MentionClassificationFailedError } from '#src/mentions/errors.ts';
import {
  type MentionClassifier,
  OpenAiMentionClassifier,
} from '#src/mentions/services/mention-classifier/mention-classifier.ts';

const settings = {
  model: 'gpt-6-luna',
  prices: { inputUsdPerMTok: 0.1, cachedInputUsdPerMTok: 0.01 },
};

class Classifiers {
  static over(
    api: FakeDecisionsApi,
    props: { timeoutMilliseconds?: number } = {},
  ): MentionClassifier {
    return new OpenAiMentionClassifier({
      client: api.client(),
      settings,
      ...props,
    });
  }

  static async failure(
    classifier: MentionClassifier,
  ): Promise<MentionClassificationFailedError> {
    try {
      await classifier.classify('{"text":"hello"}');
    } catch (error) {
      if (error instanceof MentionClassificationFailedError) {
        return error;
      }
      throw error;
    }
    throw new TypeError('Expected the classification to fail');
  }
}

describe('OpenAiMentionClassifier request to the Decisions API', () => {
  it('posts the model, the input and the two questions to /v1/decisions with the key as a bearer token', async () => {
    const api = new FakeDecisionsApi().replyWith(recordedDecision);

    await Classifiers.over(api).classify('{"text":"Could you review this?"}');

    expect(api.requests).toHaveLength(1);
    expect(api.requests[0]).toMatchObject({
      url: 'https://api.openai.com/v1/decisions',
      method: 'POST',
      authorization: 'Bearer test-key',
      contentType: 'application/json',
    });
    expect(api.requests[0]?.body).toEqual({
      model: 'gpt-6-luna',
      input: '{"text":"Could you review this?"}',
      questions: [
        {
          type: 'predicate',
          name: 'actionable',
          instructions: expect.stringContaining(
            'asking that person a question',
          ),
        },
        {
          type: 'score',
          name: 'urgency',
          instructions: expect.any(String),
          levels: [
            { label: '1', description: expect.any(String) },
            { label: '2', description: expect.any(String) },
            { label: '3', description: expect.any(String) },
            { label: '4', description: expect.any(String) },
            { label: '5', description: expect.any(String) },
          ],
        },
      ],
    });
  });
});

describe('OpenAiMentionClassifier reading the Decisions API response', () => {
  it('reads the predicate probability and turns the zero-based score into an urgency from 1 to 5', async () => {
    const api = new FakeDecisionsApi().replyWith(recordedDecision);

    const decision = await Classifiers.over(api).classify('{}');

    expect(decision).toMatchObject({
      model: 'gpt-6-luna',
      actionableProbability: 0.93,
      urgencyScore: 2.6,
      urgency: 4,
    });
  });
});

describe('OpenAiMentionClassifier reading urgency from the Decisions API response', () => {
  it('reads the five urgency probabilities, lowest level first', async () => {
    const api = new FakeDecisionsApi().replyWith(recordedDecision);

    const decision = await Classifiers.over(api).classify('{}');

    expect(decision.urgencyProbabilities).toEqual([0.02, 0.08, 0.3, 0.5, 0.1]);
  });

  it('still classifies a response that carries no probabilities', async () => {
    const { type, name, score } = recordedDecision.answers[1];
    const api = new FakeDecisionsApi().replyWith({
      ...recordedDecision,
      answers: [recordedDecision.answers[0], { type, name, score }],
    });

    const decision = await Classifiers.over(api).classify('{}');

    expect(decision).toMatchObject({ urgency: 4, urgencyProbabilities: null });
  });

  it.each([
    [0, 1],
    [0.4, 1],
    [0.6, 2],
    [4, 5],
  ])('maps a score of %s to an urgency of %s', async (score, urgency) => {
    const api = new FakeDecisionsApi().replyWith({
      ...recordedDecision,
      answers: [
        recordedDecision.answers[0],
        { ...recordedDecision.answers[1], score },
      ],
    });

    expect((await Classifiers.over(api).classify('{}')).urgency).toBe(urgency);
  });

  it('prices input tokens only, with cached ones at the cached rate', async () => {
    const api = new FakeDecisionsApi().replyWith(recordedDecision);

    const decision = await Classifiers.over(api).classify('{}');

    expect(decision.tokens).toEqual({
      input: 1200,
      cachedInput: 200,
      output: 0,
      reasoning: 0,
    });
    expect(decision.costMicroUsd).toBe(Math.ceil(1000 * 0.1 + 200 * 0.01));
  });

  it('accepts a response without token details, as in the guide’s example', async () => {
    const api = new FakeDecisionsApi().replyWith({
      model: 'gpt-6-luna',
      answers: recordedDecision.answers,
      usage: { input_tokens: 42, output_tokens: 0, total_tokens: 42 },
    });

    const decision = await Classifiers.over(api).classify('{}');

    expect(decision.tokens).toEqual({
      input: 42,
      cachedInput: 0,
      output: 0,
      reasoning: 0,
    });
  });
});

describe('OpenAiMentionClassifier failing on what came back', () => {
  it('fails, carrying what was billed, when one question is refused', async () => {
    const api = new FakeDecisionsApi().replyWith({
      ...recordedDecision,
      answers: [
        recordedDecision.answers[0],
        { type: 'refusal', name: 'urgency' },
      ],
    });

    const failure = await Classifiers.failure(Classifiers.over(api));

    expect(failure).toMatchObject({
      reason: 'refused',
      model: 'gpt-6-luna',
      tokens: { input: 1200, cachedInput: 200 },
      costMicroUsd: 102,
    });
  });

  it.each([
    ['an answer missing', { ...recordedDecision, answers: [] }],
    [
      'answers for other questions',
      {
        ...recordedDecision,
        answers: [{ type: 'predicate', name: 'damaged', probability: 0.9 }],
      },
    ],
  ])('fails as unreadable on %s', async (_name, body) => {
    const api = new FakeDecisionsApi().replyWith(body);

    expect(await Classifiers.failure(Classifiers.over(api))).toMatchObject({
      reason: 'unreadable',
    });
  });

  it.each([
    ['a body that is not a decision', { unexpected: true }],
    [
      'a probability above 1',
      {
        ...recordedDecision,
        answers: [
          { type: 'predicate', name: 'actionable', probability: 1.5 },
          recordedDecision.answers[1],
        ],
      },
    ],
  ])('fails as unreadable on %s', async (_name, body) => {
    const api = new FakeDecisionsApi().replyWith(body);

    expect(await Classifiers.failure(Classifiers.over(api))).toMatchObject({
      reason: 'unreadable',
    });
  });
});

describe('OpenAiMentionClassifier failing at the provider', () => {
  it.each([429, 500, 401])(
    'fails as a provider error on a %s, billing nothing',
    async (status) => {
      const api = new FakeDecisionsApi().replyWithStatus(status);

      expect(await Classifiers.failure(Classifiers.over(api))).toMatchObject({
        reason: 'provider',
        costMicroUsd: 0,
      });
    },
  );

  it('is not retried by the client, so the caller owns every retry', async () => {
    const api = new FakeDecisionsApi().replyWithStatus(500);

    await Classifiers.failure(Classifiers.over(api));

    expect(api.requests).toHaveLength(1);
  });

  it('fails a call that times out and charges it at the worst case, since it may still be billed', async () => {
    const api = new FakeDecisionsApi().replyNever();
    const classifier = Classifiers.over(api, { timeoutMilliseconds: 50 });

    const failure = await Classifiers.failure(classifier);

    expect(failure).toMatchObject({
      reason: 'provider',
      model: 'gpt-6-luna',
      costMicroUsd: classifier.worstCaseCostMicroUsd(),
    });
    expect(failure.costMicroUsd).toBeGreaterThan(0);
  });
});

describe('OpenAiMentionClassifier worst case', () => {
  it('covers the longest input at the uncached rate with nothing for output', () => {
    const classifier = Classifiers.over(new FakeDecisionsApi());

    expect(classifier.worstCaseCostMicroUsd()).toBeGreaterThan(0);
    expect(classifier.worstCaseCostMicroUsd()).toBeLessThan(1000);
  });
});
