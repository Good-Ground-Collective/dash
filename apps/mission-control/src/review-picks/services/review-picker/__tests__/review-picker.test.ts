import { zodTextFormat } from 'openai/helpers/zod';
import { describe, expect, it } from 'vitest';

import { reviewPickAnswerSchema } from '#src/review-picks/contracts/review-pick-answer.ts';
import { reviewPickInstructions } from '#src/review-picks/definitions/review-pick-instructions/review-pick-instructions.ts';
import { ReviewPickFailedError } from '#src/review-picks/errors.ts';
import {
  OpenAiReviewPicker,
  type ReviewPicker,
} from '#src/review-picks/services/review-picker/review-picker.ts';
import { FakeOpenAi } from '#src/spend/__tests__/support/fake-open-ai.ts';
import { OpenAiCost } from '#src/spend/services/open-ai-cost/open-ai-cost.ts';

const prices = {
  inputUsdPerMTok: 0.1,
  cachedInputUsdPerMTok: 0.01,
  outputUsdPerMTok: 0.5,
};
const settings = {
  model: 'gpt-test',
  prices,
  maxOutputTokens: 1_000,
  maxInputBytes: 120_000,
};
const input = '<diff>\n{"hunks":[]}\n</diff>';

class Pickers {
  static over(openai: FakeOpenAi): ReviewPicker {
    return new OpenAiReviewPicker({
      client: openai.client({ timeoutMs: 200 }),
      settings,
    });
  }

  static async failure(picker: ReviewPicker): Promise<ReviewPickFailedError> {
    try {
      await picker.pick(input);
    } catch (error) {
      if (error instanceof ReviewPickFailedError) {
        return error;
      }
      throw error;
    }
    throw new TypeError('Expected picking to fail');
  }
}

describe('OpenAiReviewPicker picking', () => {
  it('sends one call with the diff only in the input and the ceiling it was built with', async () => {
    const openai = new FakeOpenAi().replyWithDraft({ draft: { picks: [] } });

    await Pickers.over(openai).pick(input);

    expect(openai.requests).toHaveLength(1);
    expect(openai.requests[0]).toMatchObject({
      model: 'gpt-test',
      maxOutputTokens: 1_000,
      instructions: reviewPickInstructions,
      input,
      text: { format: { type: 'json_schema', name: 'review_picks' } },
    });
    expect(reviewPickInstructions).not.toContain('{"hunks"');
  });

  it('asks the provider not to store the request', async () => {
    const openai = new FakeOpenAi().replyWithDraft({ draft: { picks: [] } });

    await Pickers.over(openai).pick(input);

    expect(openai.requests[0]).toMatchObject({ store: false });
  });

  it('charges the worst case when the response reports no usage', async () => {
    const openai = new FakeOpenAi().replyWithoutUsage({
      draft: { picks: [] },
    });
    const picker = Pickers.over(openai);

    await expect(picker.pick(input)).resolves.toMatchObject({
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: picker.worstCaseCostMicroUsd(),
    });
  });

  it('returns the picks as answered, with the model and what the call cost', async () => {
    const openai = new FakeOpenAi().replyWithDraft({
      draft: {
        picks: [
          { ref: 'h1', reason: 'Touches the charge.' },
          { ref: 'h4', reason: 'Not a real hunk.' },
        ],
      },
      usage: {
        inputTokens: 1_000_000,
        cachedTokens: 0,
        outputTokens: 1_000_000,
        reasoningTokens: 0,
      },
    });

    const picked = await Pickers.over(openai).pick(input);

    expect(picked).toMatchObject({
      answer: {
        picks: [
          { ref: 'h1', reason: 'Touches the charge.' },
          { ref: 'h4', reason: 'Not a real hunk.' },
        ],
      },
      model: 'gpt-test-2026-11-01',
      costMicroUsd: 600_000,
    });
  });
});

describe('OpenAiReviewPicker failing', () => {
  it('maps a stop at the output ceiling to ceiling and charges the tokens used', async () => {
    const openai = new FakeOpenAi().replyIncomplete({
      reason: 'max_output_tokens',
    });

    await expect(Pickers.failure(Pickers.over(openai))).resolves.toMatchObject({
      reason: 'ceiling',
      costMicroUsd: 200,
    });
  });

  it('maps any other stop to incomplete', async () => {
    const openai = new FakeOpenAi().replyIncomplete({
      reason: 'content_filter',
    });

    await expect(Pickers.failure(Pickers.over(openai))).resolves.toMatchObject({
      reason: 'incomplete',
    });
  });

  it('maps a refusal to refused', async () => {
    const openai = new FakeOpenAi().replyRefusal({});

    await expect(Pickers.failure(Pickers.over(openai))).resolves.toMatchObject({
      reason: 'refused',
    });
  });

  it('maps an answer that is not the picks to unreadable', async () => {
    const openai = new FakeOpenAi()
      .replyWithText({ text: 'Read the cart.' })
      .replyWithDraft({ draft: { picks: [{ ref: 'h1' }] } });
    const picker = Pickers.over(openai);

    await expect(Pickers.failure(picker)).resolves.toMatchObject({
      reason: 'unreadable',
      costMicroUsd: 200,
    });
    await expect(Pickers.failure(picker)).resolves.toMatchObject({
      reason: 'unreadable',
    });
  });

  it('charges a timeout at the worst case', async () => {
    const openai = new FakeOpenAi().replyNever();
    const picker = Pickers.over(openai);

    await expect(Pickers.failure(picker)).resolves.toMatchObject({
      reason: 'provider',
      model: 'gpt-test',
      costMicroUsd: picker.worstCaseCostMicroUsd(),
    });
  });
});

describe('OpenAiReviewPicker failing differently', () => {
  it('maps a body that is not JSON to unreadable instead of throwing', async () => {
    const openai = new FakeOpenAi().replyWithMalformedBody();

    await expect(Pickers.failure(Pickers.over(openai))).resolves.toMatchObject({
      reason: 'unreadable',
    });
  });

  it('charges any other API error nothing', async () => {
    const openai = new FakeOpenAi().replyWithError(500);

    await expect(Pickers.failure(Pickers.over(openai))).resolves.toMatchObject({
      reason: 'provider',
      model: null,
      costMicroUsd: 0,
    });
  });
});

describe('OpenAiReviewPicker.worstCaseCostMicroUsd', () => {
  it('prices the instructions, the schema and a full diff at three bytes a token, plus the output ceiling', () => {
    const schemaBytes = Buffer.byteLength(
      JSON.stringify(
        zodTextFormat(reviewPickAnswerSchema, 'review_picks').schema,
      ),
      'utf8',
    );
    const bytes =
      Buffer.byteLength(reviewPickInstructions, 'utf8') +
      schemaBytes +
      settings.maxInputBytes;

    expect(
      new OpenAiReviewPicker({
        client: new FakeOpenAi().client(),
        settings,
      }).worstCaseCostMicroUsd(),
    ).toBe(
      OpenAiCost.ceiling({
        inputTokens: Math.ceil(bytes / 3),
        maxOutputTokens: 1_000,
        prices,
      }),
    );
  });
});
