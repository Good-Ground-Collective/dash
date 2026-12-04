import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import type { Response } from 'openai/resources/responses/responses';

import {
  reviewPickAnswerFromTextSchema,
  reviewPickAnswerSchema,
  type ReviewPickRawAnswer,
} from '#src/review-picks/contracts/review-pick-answer.ts';
import type { ReviewPickFailureReason } from '#src/review-picks/contracts/review-pick-set.ts';
import { reviewPickInstructions } from '#src/review-picks/definitions/review-pick-instructions/review-pick-instructions.ts';
import { ReviewPickFailedError } from '#src/review-picks/errors.ts';
import {
  type OpenAiReviewPickerProps,
  openAiReviewPickerPropsSchema,
} from '#src/review-picks/services/review-picker/review-picker-props.ts';
import type {
  OpenAiPrices,
  OpenAiTokens,
} from '#src/spend/contracts/openai-spend.ts';
import { OpenAiCost } from '#src/spend/services/open-ai-cost/open-ai-cost.ts';

const bytesPerToken = 3;

/** What the model picked, as it answered, and what the call cost. */
export interface ReviewPicked {
  answer: ReviewPickRawAnswer;
  model: string;
  tokens: OpenAiTokens;
  costMicroUsd: number;
}

export interface ReviewPicker {
  /** Asks the model which hunks of the input are most worth reading. The answer is not yet checked against the diff. Throws `ReviewPickFailedError`, carrying what the call cost, when no usable answer came back. */
  pick(input: string): Promise<ReviewPicked>;
  /** The most one call can cost: the instructions, the answer schema and a diff at its byte cap as input, every token uncached, and the whole output ceiling used. */
  worstCaseCostMicroUsd(): number;
}

/** Picks with OpenAI's Responses API and a structured answer. Retrying belongs to the caller, so the client is built without retries. */
export class OpenAiReviewPicker implements ReviewPicker {
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly prices: OpenAiPrices;
  private readonly maxOutputTokens: number;
  private readonly maxInputBytes: number;

  constructor(props: OpenAiReviewPickerProps) {
    const { client, settings } = openAiReviewPickerPropsSchema.parse(props);
    this.client = client;
    this.model = settings.model;
    this.prices = settings.prices;
    this.maxOutputTokens = settings.maxOutputTokens;
    this.maxInputBytes = settings.maxInputBytes;
  }

  async pick(input: string): Promise<ReviewPicked> {
    const response = await this.send(input);
    const tokens = OpenAiReviewPicker.tokensOf(response);
    const costMicroUsd =
      response.usage === undefined
        ? this.worstCaseCostMicroUsd()
        : OpenAiCost.price({ tokens, prices: this.prices });
    const fail = (reason: ReviewPickFailureReason, cause?: unknown) =>
      new ReviewPickFailedError({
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
    if (OpenAiReviewPicker.refused(response)) {
      throw fail('refused');
    }

    const parsed = reviewPickAnswerFromTextSchema.safeParse(
      OpenAiReviewPicker.textOf(response),
    );
    if (!parsed.success) {
      throw fail('unreadable', parsed.error);
    }
    return { answer: parsed.data, model: response.model, tokens, costMicroUsd };
  }

  /** Counts UTF-8 bytes at three per token, so multi-byte text is not underpriced by counting characters. The answer schema is sent with every request, so it counts too. */
  worstCaseCostMicroUsd(): number {
    const inputBytes =
      Buffer.byteLength(reviewPickInstructions, 'utf8') +
      Buffer.byteLength(
        JSON.stringify(OpenAiReviewPicker.outputFormat().schema),
        'utf8',
      ) +
      this.maxInputBytes;
    return OpenAiCost.ceiling({
      inputTokens: Math.ceil(inputBytes / bytesPerToken),
      maxOutputTokens: this.maxOutputTokens,
      prices: this.prices,
    });
  }

  /** A body the SDK cannot parse as JSON is unreadable, and was still processed, so it is charged at the worst case. A timed-out request may still finish and be billed, so it is charged at the worst case. Any other API error is charged nothing. */
  private async send(input: string): Promise<Response> {
    try {
      return await this.client.responses.create({
        model: this.model,
        instructions: reviewPickInstructions,
        input,
        max_output_tokens: this.maxOutputTokens,
        store: false,
        text: { format: OpenAiReviewPicker.outputFormat() },
      });
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new ReviewPickFailedError({
          reason: 'unreadable',
          model: this.model,
          tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
          costMicroUsd: this.worstCaseCostMicroUsd(),
          cause: error,
        });
      }
      if (!(error instanceof OpenAI.APIError)) throw error;
      const timedOut = error instanceof OpenAI.APIConnectionTimeoutError;
      throw new ReviewPickFailedError({
        reason: 'provider',
        model: timedOut ? this.model : null,
        tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
        costMicroUsd: timedOut ? this.worstCaseCostMicroUsd() : 0,
        cause: error,
      });
    }
  }

  /** Builds the picker on its own OpenAI client: no retries, since the caller owns them, and a 60-second timeout. */
  static fromSettings(
    settings: OpenAiReviewPickerProps['settings'] & { apiKey: string },
  ): OpenAiReviewPicker {
    const client = new OpenAI({
      apiKey: settings.apiKey,
      maxRetries: 0,
      timeout: 60_000,
    });
    return new OpenAiReviewPicker({ client, settings });
  }

  private static outputFormat() {
    return zodTextFormat(reviewPickAnswerSchema, 'review_picks');
  }

  private static tokensOf(response: Response): OpenAiTokens {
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
