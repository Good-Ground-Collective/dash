import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';

import type { SummaryWritten } from '#src/summaries/contracts/summary-outcome.ts';
import { SummaryWriteFailedError } from '#src/summaries/errors.ts';
import type { SessionSummarizer } from '#src/summaries/services/session-summarizer/session-summarizer.ts';
import { SummaryWriteAttempt } from '#src/summaries/services/summary-write-attempt/summary-write-attempt.ts';

const written: SummaryWritten = {
  text: 'Done.',
  model: 'gpt-test',
  tokens: { input: 100, cachedInput: 0, output: 20, reasoning: 0 },
  costMicroUsd: 10,
};

const policy = { maxAttempts: 3, intervalSeconds: 0, backoffRate: 1 };

class ScriptedSummarizer implements SessionSummarizer {
  calls = 0;
  private readonly script: (SummaryWritten | Error)[];

  constructor(...script: (SummaryWritten | Error)[]) {
    this.script = script;
  }

  async summarise(): Promise<SummaryWritten> {
    this.calls += 1;
    const next = this.script.shift();
    if (next === undefined) throw new TypeError('Nothing scripted');
    if (next instanceof Error) throw next;
    return next;
  }

  worstCaseCostMicroUsd(): number {
    return 50;
  }
}

class Failures {
  static of(cause: Error, costMicroUsd = 5): SummaryWriteFailedError {
    return new SummaryWriteFailedError({
      reason: 'provider',
      model: null,
      tokens: { input: 7, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd,
      cause,
    });
  }

  static serverError(): SummaryWriteFailedError {
    return Failures.of(
      new OpenAI.InternalServerError(500, undefined, 'down', new Headers()),
    );
  }

  static rateLimit(): SummaryWriteFailedError {
    return Failures.of(
      new OpenAI.RateLimitError(429, undefined, 'slow down', new Headers()),
    );
  }

  static timeout(): SummaryWriteFailedError {
    return Failures.of(new OpenAI.APIConnectionTimeoutError(), 50);
  }
}

describe('SummaryWriteAttempt.untilSettled retrying', () => {
  it('returns the summary of a first try that works, with its own cost', async () => {
    const summarizer = new ScriptedSummarizer(written);

    await expect(
      SummaryWriteAttempt.untilSettled({ summarizer, input: 'x', ...policy }),
    ).resolves.toEqual({ status: 'written', written });
    expect(summarizer.calls).toBe(1);
  });

  it('tries again after a server error or a rate limit and adds the earlier spend', async () => {
    const summarizer = new ScriptedSummarizer(
      Failures.serverError(),
      Failures.rateLimit(),
      written,
    );

    const outcome = await SummaryWriteAttempt.untilSettled({
      summarizer,
      input: 'x',
      ...policy,
    });

    expect(summarizer.calls).toBe(3);
    expect(outcome).toMatchObject({
      status: 'written',
      written: {
        costMicroUsd: 20,
        tokens: { input: 114, output: 20 },
      },
    });
  });

  it('gives up after the bounded number of tries with a failed outcome carrying every try’s spend', async () => {
    const summarizer = new ScriptedSummarizer(
      Failures.serverError(),
      Failures.serverError(),
      Failures.serverError(),
      written,
    );

    const outcome = await SummaryWriteAttempt.untilSettled({
      summarizer,
      input: 'x',
      ...policy,
    });

    expect(summarizer.calls).toBe(3);
    expect(outcome).toMatchObject({
      status: 'failed',
      failure: { reason: 'provider', costMicroUsd: 15 },
    });
  });
});

describe('SummaryWriteAttempt.untilSettled giving up', () => {
  it('does not retry a timeout, which may already be billed', async () => {
    const summarizer = new ScriptedSummarizer(Failures.timeout(), written);

    const outcome = await SummaryWriteAttempt.untilSettled({
      summarizer,
      input: 'x',
      ...policy,
    });

    expect(summarizer.calls).toBe(1);
    expect(outcome).toMatchObject({
      status: 'failed',
      failure: { costMicroUsd: 50 },
    });
  });

  it('does not retry an answer that was no good', async () => {
    const summarizer = new ScriptedSummarizer(
      new SummaryWriteFailedError({
        reason: 'refused',
        model: 'gpt-test',
        tokens: written.tokens,
        costMicroUsd: 3,
      }),
      written,
    );

    const outcome = await SummaryWriteAttempt.untilSettled({
      summarizer,
      input: 'x',
      ...policy,
    });

    expect(summarizer.calls).toBe(1);
    expect(outcome).toMatchObject({
      status: 'failed',
      failure: { reason: 'refused', costMicroUsd: 3 },
    });
  });

  it('lets a bug that is no summary failure surface', async () => {
    const summarizer = new ScriptedSummarizer(new TypeError('bug'));

    await expect(
      SummaryWriteAttempt.untilSettled({ summarizer, input: 'x', ...policy }),
    ).rejects.toThrow(TypeError);
  });
});
