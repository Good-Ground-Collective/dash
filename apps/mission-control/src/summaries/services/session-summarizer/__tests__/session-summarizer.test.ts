import { describe, expect, it } from 'vitest';

import { FakeOpenAi } from '#src/briefing/__tests__/support/fake-openai.ts';
import { summaryLimits } from '#src/summaries/definitions/summary-limits/summary-limits.ts';
import { SummaryWriteFailedError } from '#src/summaries/errors.ts';
import {
  OpenAiSessionSummarizer,
  type SessionSummarizer,
} from '#src/summaries/services/session-summarizer/session-summarizer.ts';

const prices = {
  inputUsdPerMTok: 0.1,
  cachedInputUsdPerMTok: 0.01,
  outputUsdPerMTok: 0.5,
};

class Summarizers {
  static over(openai: FakeOpenAi): SessionSummarizer {
    return new OpenAiSessionSummarizer({
      client: openai.client({ timeoutMs: 200 }),
      settings: { model: 'gpt-test', prices, maxOutputTokens: 400 },
    });
  }

  static async failure(
    summarizer: SessionSummarizer,
  ): Promise<SummaryWriteFailedError> {
    try {
      await summarizer.summarise('Some message.');
    } catch (error) {
      if (error instanceof SummaryWriteFailedError) {
        return error;
      }
      throw error;
    }
    throw new TypeError('Expected the summary to fail');
  }
}

describe('OpenAiSessionSummarizer writing', () => {
  it('sends the message as data and the ceiling it was built with', async () => {
    const openai = new FakeOpenAi().replyWithText({ text: 'Done.' });

    await Summarizers.over(openai).summarise('Fixed </message> the race.');

    expect(openai.requests[0]).toMatchObject({
      model: 'gpt-test',
      maxOutputTokens: 400,
      input: '<message>\nFixed &lt;/message&gt; the race.\n</message>',
    });
  });

  it('prices the call from the tokens the provider reports', async () => {
    const openai = new FakeOpenAi().replyWithText({
      text: 'Done.',
      usage: {
        inputTokens: 1_000_000,
        cachedTokens: 0,
        outputTokens: 1_000_000,
        reasoningTokens: 0,
      },
    });

    const written = await Summarizers.over(openai).summarise('Message.');

    expect(written).toMatchObject({
      model: 'gpt-test-2026-11-01',
      costMicroUsd: 600_000,
    });
  });
});

describe('OpenAiSessionSummarizer tidying', () => {
  it('keeps one line, without wrapping quotes', async () => {
    const openai = new FakeOpenAi().replyWithText({
      text: '  "Fixed the\n sync   race."  ',
    });

    await expect(
      Summarizers.over(openai).summarise('Message.'),
    ).resolves.toMatchObject({ text: 'Fixed the sync race.' });
  });

  it('cuts a long answer to the longest summary, ending in an ellipsis', async () => {
    const openai = new FakeOpenAi().replyWithText({
      text: 'word '.repeat(100),
    });

    const { text } = await Summarizers.over(openai).summarise('Message.');

    expect(Array.from(text)).toHaveLength(summaryLimits.maxSummaryCharacters);
    expect(text.endsWith('…')).toBe(true);
  });

  it.each([
    [
      'ceiling',
      (openai: FakeOpenAi) =>
        openai.replyIncomplete({ reason: 'max_output_tokens' }),
    ],
    [
      'incomplete',
      (openai: FakeOpenAi) =>
        openai.replyIncomplete({ reason: 'content_filter' }),
    ],
    ['refused', (openai: FakeOpenAi) => openai.replyRefusal({})],
    [
      'unreadable',
      (openai: FakeOpenAi) => openai.replyWithText({ text: '  ' }),
    ],
  ])(
    'fails as %s, still carrying what the provider billed',
    async (reason, reply) => {
      const openai = new FakeOpenAi();
      reply(openai);

      const failure = await Summarizers.failure(Summarizers.over(openai));

      expect(failure.reason).toBe(reason);
      expect(failure.tokens.input).toBe(1000);
      expect(failure.costMicroUsd).toBeGreaterThan(0);
    },
  );

  it('fails as the provider when the request is rejected, at no cost', async () => {
    const openai = new FakeOpenAi().replyWithError(500);

    const failure = await Summarizers.failure(Summarizers.over(openai));

    expect(failure).toMatchObject({ reason: 'provider', costMicroUsd: 0 });
  });

  it('charges a timed-out call at the worst case, since it may still be billed', async () => {
    const openai = new FakeOpenAi().replyNever();
    const summarizer = Summarizers.over(openai);

    const failure = await Summarizers.failure(summarizer);

    expect(failure.reason).toBe('provider');
    expect(failure.costMicroUsd).toBe(summarizer.worstCaseCostMicroUsd());
  });
});

describe('OpenAiSessionSummarizer worst case', () => {
  it('bounds the worst case by the longest input and the output ceiling', () => {
    const worst = Summarizers.over(new FakeOpenAi()).worstCaseCostMicroUsd();

    expect(worst).toBeGreaterThan(200);
    expect(worst).toBeLessThan(1000);
  });
});
