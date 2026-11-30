import { setTimeout as delay } from 'node:timers/promises';

import { DBOS } from '@dbos-inc/dbos-sdk';
import OpenAI from 'openai';

import type { BriefingTokens } from '#src/briefing/contracts/briefing-written.ts';
import type { SummaryOutcome } from '#src/summaries/contracts/summary-outcome.ts';
import { SummaryWriteFailedError } from '#src/summaries/errors.ts';
import type { SessionSummarizer } from '#src/summaries/services/session-summarizer/session-summarizer.ts';

interface SummaryRetryPolicy {
  maxAttempts: number;
  intervalSeconds: number;
  backoffRate: number;
}

/** Writing one summary with a bounded number of tries, settled the way a durable step needs: always an outcome to keep, never an error. */
export class SummaryWriteAttempt {
  /** Runs every try inside one durable step, so the step's checkpoint holds the outcome with the spend of all tries and a replay records the same cost. The step's own retries are off. */
  static async runAsStep(props: {
    summarizer: SessionSummarizer;
    input: string;
    step: SummaryRetryPolicy & { name: string };
  }): Promise<SummaryOutcome> {
    const { step, ...attempt } = props;
    return DBOS.runStep(
      () => SummaryWriteAttempt.untilSettled({ ...attempt, ...step }),
      { name: step.name, retriesAllowed: false },
    );
  }

  /** Tries up to `maxAttempts` times, waiting longer after each retried one, then gives up with a failed outcome. A rate limit, a server error or a connection that never reached the provider is retried; a timeout may already be billed, so it is not. The spend of every try is folded into the outcome. */
  static async untilSettled(
    props: {
      summarizer: SessionSummarizer;
      input: string;
    } & SummaryRetryPolicy,
  ): Promise<SummaryOutcome> {
    const { summarizer, input, maxAttempts, intervalSeconds, backoffRate } =
      props;
    const failures: SummaryWriteFailedError[] = [];

    for (let tried = 1; tried <= maxAttempts; tried += 1) {
      try {
        const written = await summarizer.summarise(input);
        return SummaryWriteAttempt.withEarlierSpend({
          outcome: { status: 'written', written },
          earlier: failures,
        });
      } catch (error) {
        if (!(error instanceof SummaryWriteFailedError)) {
          throw error;
        }
        failures.push(error);
        if (!SummaryWriteAttempt.worthRetrying(error)) {
          break;
        }
        if (tried < maxAttempts) {
          await delay(intervalSeconds * backoffRate ** (tried - 1) * 1000);
        }
      }
    }

    const last = failures.pop();
    if (last === undefined) {
      return {
        status: 'failed',
        failure: {
          reason: 'provider',
          model: null,
          tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
          costMicroUsd: 0,
        },
      };
    }
    return SummaryWriteAttempt.withEarlierSpend({
      outcome: {
        status: 'failed',
        failure: {
          reason: last.reason,
          model: last.model,
          tokens: last.tokens,
          costMicroUsd: last.costMicroUsd,
        },
      },
      earlier: failures,
    });
  }

  /** Adds what the tries before the settled one had already cost, since only the last try's outcome is kept. */
  private static withEarlierSpend(props: {
    outcome: SummaryOutcome;
    earlier: SummaryWriteFailedError[];
  }): SummaryOutcome {
    const { outcome, earlier } = props;
    const spend =
      outcome.status === 'written' ? outcome.written : outcome.failure;
    const tokens = earlier.reduce<BriefingTokens>(
      (sum, error) => ({
        input: sum.input + error.tokens.input,
        cachedInput: sum.cachedInput + error.tokens.cachedInput,
        output: sum.output + error.tokens.output,
        reasoning: sum.reasoning + error.tokens.reasoning,
      }),
      spend.tokens,
    );
    const costMicroUsd = earlier.reduce(
      (sum, error) => sum + error.costMicroUsd,
      spend.costMicroUsd,
    );

    if (outcome.status === 'written') {
      return {
        status: 'written',
        written: { ...outcome.written, tokens, costMicroUsd },
      };
    }
    return {
      status: 'failed',
      failure: { ...outcome.failure, tokens, costMicroUsd },
    };
  }

  private static worthRetrying(error: SummaryWriteFailedError): boolean {
    return (
      error.reason === 'provider' &&
      !(error.cause instanceof OpenAI.APIConnectionTimeoutError) &&
      (error.cause instanceof OpenAI.APIConnectionError ||
        error.cause instanceof OpenAI.RateLimitError ||
        error.cause instanceof OpenAI.InternalServerError)
    );
  }
}
