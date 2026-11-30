import OpenAI from 'openai';
import type { Response } from 'openai/resources/responses/responses';

import type {
  BriefingPrices,
  BriefingTokens,
} from '#src/briefing/contracts/briefing-written.ts';
import { BriefingCost } from '#src/briefing/services/briefing-cost/briefing-cost.ts';
import type { SummaryWritten } from '#src/summaries/contracts/summary-outcome.ts';
import { summaryInstructions } from '#src/summaries/definitions/summary-instructions/summary-instructions.ts';
import { summaryLimits } from '#src/summaries/definitions/summary-limits/summary-limits.ts';
import {
  SummaryWriteFailedError,
  type SummaryFailureReason,
} from '#src/summaries/errors.ts';
import {
  type OpenAiSessionSummarizerProps,
  openAiSessionSummarizerPropsSchema,
} from '#src/summaries/services/session-summarizer/session-summarizer-props.ts';

const bytesPerToken = 3;
const bytesPerCharacter = 4;
const wrappingQuotes = /^["'“”‘’`]+|["'“”‘’`]+$/gu;

export interface SessionSummarizer {
  /** Writes the one-line summary of text already stripped of code and cut to length. Throws `SummaryWriteFailedError`, carrying what the attempt cost, when no usable summary came back. */
  summarise(input: string): Promise<SummaryWritten>;
  /** The most one summary can cost: the longest input, every token uncached, and the whole output ceiling used. */
  worstCaseCostMicroUsd(): number;
}

/** Summarises with OpenAI's Responses API. Retrying belongs to the caller, so the client is built without retries. */
export class OpenAiSessionSummarizer implements SessionSummarizer {
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly prices: BriefingPrices;
  private readonly maxOutputTokens: number;

  constructor(props: OpenAiSessionSummarizerProps) {
    const { client, settings } =
      openAiSessionSummarizerPropsSchema.parse(props);
    this.client = client;
    this.model = settings.model;
    this.prices = settings.prices;
    this.maxOutputTokens = settings.maxOutputTokens;
  }

  async summarise(input: string): Promise<SummaryWritten> {
    const response = await this.send(input);
    const tokens = OpenAiSessionSummarizer.tokensOf(response);
    const costMicroUsd = BriefingCost.price({ tokens, prices: this.prices });
    const fail = (reason: SummaryFailureReason, cause?: unknown) =>
      new SummaryWriteFailedError({
        reason,
        model: response.model,
        tokens,
        costMicroUsd,
        cause,
      });

    if (response.status === 'incomplete') {
      throw fail(
        response.incomplete_details?.reason === 'max_output_tokens'
          ? 'ceiling'
          : 'incomplete',
      );
    }
    if (response.status !== 'completed') {
      throw fail('incomplete');
    }
    if (OpenAiSessionSummarizer.refused(response)) {
      throw fail('refused');
    }

    const text = OpenAiSessionSummarizer.oneLine(
      OpenAiSessionSummarizer.textOf(response),
    );
    if (text === '') {
      throw fail('unreadable');
    }
    return { text, model: response.model, tokens, costMicroUsd };
  }

  /** Counts UTF-8 bytes at three per token, with the longest input at four bytes a character, so multi-byte text is not underpriced. */
  worstCaseCostMicroUsd(): number {
    const inputBytes =
      Buffer.byteLength(summaryInstructions, 'utf8') +
      summaryLimits.maxInputCharacters * bytesPerCharacter;
    return BriefingCost.ceiling({
      inputTokens: Math.ceil(inputBytes / bytesPerToken),
      maxOutputTokens: this.maxOutputTokens,
      prices: this.prices,
    });
  }

  /** A timed-out request may still finish and be billed, so it is charged at the worst case. */
  private async send(input: string): Promise<Response> {
    try {
      return await this.client.responses.create({
        model: this.model,
        instructions: summaryInstructions,
        input: OpenAiSessionSummarizer.promptFor(input),
        max_output_tokens: this.maxOutputTokens,
      });
    } catch (error) {
      if (!(error instanceof OpenAI.APIError)) throw error;
      const timedOut = error instanceof OpenAI.APIConnectionTimeoutError;
      throw new SummaryWriteFailedError({
        reason: 'provider',
        model: timedOut ? this.model : null,
        tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
        costMicroUsd: timedOut ? this.worstCaseCostMicroUsd() : 0,
        cause: error,
      });
    }
  }

  /** Builds the summarizer on its own OpenAI client: no retries, since the caller owns them, and a 30-second timeout. */
  static fromSettings(
    settings: OpenAiSessionSummarizerProps['settings'] & { apiKey: string },
  ): OpenAiSessionSummarizer {
    const client = new OpenAI({
      apiKey: settings.apiKey,
      maxRetries: 0,
      timeout: 30_000,
    });
    return new OpenAiSessionSummarizer({ client, settings });
  }

  /** Escapes `<` and `>` so a message holding `</message>` can't close the data block early. */
  static promptFor(input: string): string {
    const escaped = input.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `<message>\n${escaped}\n</message>`;
  }

  /** One line of at most `maxSummaryCharacters`, ending in an ellipsis when it had to be cut. */
  private static oneLine(text: string): string {
    const line = text
      .replaceAll(/\s+/gu, ' ')
      .trim()
      .replaceAll(wrappingQuotes, '')
      .trim();
    const characters = Array.from(line);
    if (characters.length <= summaryLimits.maxSummaryCharacters) {
      return line;
    }
    return `${characters
      .slice(0, summaryLimits.maxSummaryCharacters - 1)
      .join('')
      .trimEnd()}…`;
  }

  private static tokensOf(response: Response): BriefingTokens {
    const { usage } = response;
    return {
      input: usage?.input_tokens ?? 0,
      cachedInput: usage?.input_tokens_details.cached_tokens ?? 0,
      output: usage?.output_tokens ?? 0,
      reasoning: usage?.output_tokens_details.reasoning_tokens ?? 0,
    };
  }

  private static refused(response: Response): boolean {
    return response.output.some(
      (item) =>
        item.type === 'message' &&
        item.content.some((part) => part.type === 'refusal'),
    );
  }

  private static textOf(response: Response): string {
    return response.output
      .flatMap((item) => (item.type === 'message' ? item.content : []))
      .flatMap((part) => (part.type === 'output_text' ? [part.text] : []))
      .join('');
  }
}
