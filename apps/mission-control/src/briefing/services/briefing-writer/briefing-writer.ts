import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import type { Response } from 'openai/resources/responses/responses';

import {
  briefingCompositionSchema,
  compositionFromTextSchema,
} from '#src/briefing/contracts/briefing-composition.ts';
import type { BriefingSnapshotDigest } from '#src/briefing/contracts/briefing-snapshot.ts';
import {
  type BriefingLinkedText,
  type BriefingWritten,
  briefingWrittenTextSchema,
} from '#src/briefing/contracts/briefing-written.ts';
import { briefingInstructions } from '#src/briefing/definitions/briefing-instructions/briefing-instructions.ts';
import {
  BriefingWriteFailedError,
  type BriefingWriteFailureReason,
} from '#src/briefing/errors.ts';
import { BriefingRefLinks } from '#src/briefing/services/briefing-ref-links/briefing-ref-links.ts';
import { BriefingLengthTrim } from '#src/briefing/services/briefing-length-trim/briefing-length-trim.ts';
import { BriefingRepeatTrim } from '#src/briefing/services/briefing-repeat-trim/briefing-repeat-trim.ts';
import {
  type OpenAiBriefingWriterProps,
  openAiBriefingWriterPropsSchema,
} from '#src/briefing/services/briefing-writer/briefing-writer-props.ts';
import type { BriefingModel } from '#src/platform/definitions/config/briefing-environment.ts';
import type { OpenAiTokens } from '#src/spend/contracts/openai-spend.ts';
import { OpenAiCost } from '#src/spend/services/open-ai-cost/open-ai-cost.ts';

const bytesPerToken = 3;

export interface BriefingWriter {
  /**
   * Writes the briefing for a snapshot with `model`, charged at its prices. Throws
   * `BriefingWriteFailedError`, carrying what the run cost, when no usable briefing came back.
   */
  write(
    snapshot: BriefingSnapshotDigest,
    model: BriefingModel,
  ): Promise<BriefingWritten>;
  /**
   * The most a run of `model` on this snapshot could cost, for checking the budget before calling
   * it.
   */
  worstCaseCostMicroUsd(
    snapshot: BriefingSnapshotDigest,
    model: BriefingModel,
  ): number;
}

/** Writes the briefing with OpenAI's Responses API. Retrying belongs to the caller, so the client is built without retries. */
export class OpenAiBriefingWriter implements BriefingWriter {
  private readonly client: OpenAI;
  private readonly maxOutputTokens: number;

  constructor(props: OpenAiBriefingWriterProps) {
    const { client, settings } = openAiBriefingWriterPropsSchema.parse(props);
    this.client = client;
    this.maxOutputTokens = settings.maxOutputTokens;
  }

  async write(
    snapshot: BriefingSnapshotDigest,
    model: BriefingModel,
  ): Promise<BriefingWritten> {
    const response = await this.send(snapshot, model);
    const tokens = OpenAiBriefingWriter.tokensOf(response);
    const costMicroUsd = OpenAiCost.price({ tokens, prices: model.prices });
    const fail = (reason: BriefingWriteFailureReason, cause?: unknown) =>
      new BriefingWriteFailedError({
        reason,
        model: response.model,
        tokens,
        costMicroUsd,
        cause,
      });

    const incomplete = OpenAiBriefingWriter.incompleteReason(response);
    if (incomplete !== null) throw fail(incomplete);
    if (OpenAiBriefingWriter.refusalOf(response) !== null) {
      throw fail('refused');
    }

    const parsed = compositionFromTextSchema.safeParse(
      OpenAiBriefingWriter.textOf(response),
    );
    if (!parsed.success) throw fail('unreadable', parsed.error);

    const linked = BriefingLengthTrim.of(
      BriefingRepeatTrim.of(
        BriefingRefLinks.attach({ composition: parsed.data, snapshot }),
      ),
    );
    if (OpenAiBriefingWriter.hasNothingReadable(linked)) {
      throw fail('unreadable');
    }
    if (linked.opening.segments.length === 0) throw fail('noOpening');

    const valid = briefingWrittenTextSchema.safeParse(linked);
    if (!valid.success) throw fail('unreadable', valid.error);

    return {
      ...valid.data,
      unknownRefs: linked.unknownRefs,
      model: response.model,
      tokens,
      costMicroUsd,
      prices: model.prices,
    };
  }

  /** Counts UTF-8 bytes at three per token, so multi-byte text such as CJK is not underpriced by counting characters. The output schema is sent with every request, so it counts too. */
  worstCaseCostMicroUsd(
    snapshot: BriefingSnapshotDigest,
    model: BriefingModel,
  ): number {
    const inputBytes = [
      briefingInstructions,
      OpenAiBriefingWriter.promptFor(snapshot),
      JSON.stringify(OpenAiBriefingWriter.outputFormat().schema),
    ].reduce((total, text) => total + Buffer.byteLength(text, 'utf8'), 0);
    return OpenAiCost.ceiling({
      inputTokens: Math.ceil(inputBytes / bytesPerToken),
      maxOutputTokens: this.maxOutputTokens,
      prices: model.prices,
    });
  }

  /** A timed-out request may still finish and be billed, so it is charged at the worst case. */
  private async send(
    snapshot: BriefingSnapshotDigest,
    model: BriefingModel,
  ): Promise<Response> {
    try {
      return await this.client.responses.create({
        model: model.model,
        instructions: briefingInstructions,
        input: OpenAiBriefingWriter.promptFor(snapshot),
        max_output_tokens: this.maxOutputTokens,
        text: { format: OpenAiBriefingWriter.outputFormat() },
      });
    } catch (error) {
      if (!(error instanceof OpenAI.APIError)) throw error;
      const timedOut = error instanceof OpenAI.APIConnectionTimeoutError;
      throw new BriefingWriteFailedError({
        reason: 'provider',
        model: timedOut ? model.model : null,
        tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
        costMicroUsd: timedOut
          ? this.worstCaseCostMicroUsd(snapshot, model)
          : 0,
        cause: error,
      });
    }
  }

  /** Builds the writer on its own OpenAI client: no retries, since the caller owns them, and a 60-second timeout. */
  static fromSettings(
    settings: OpenAiBriefingWriterProps['settings'] & { apiKey: string },
  ): OpenAiBriefingWriter {
    const client = new OpenAI({
      apiKey: settings.apiKey,
      maxRetries: 0,
      timeout: 60_000,
    });
    return new OpenAiBriefingWriter({ client, settings });
  }

  /**
   * Escapes `<` and `>` as JSON unicode escapes, so text from GitHub such as a title holding
   * `</snapshot>` can't close the data block early. The JSON still parses to the same snapshot.
   */
  static promptFor(snapshot: BriefingSnapshotDigest): string {
    const json = JSON.stringify(snapshot)
      .replaceAll('<', '\\u003c')
      .replaceAll('>', '\\u003e');
    return `<snapshot>\n${json}\n</snapshot>`;
  }

  private static outputFormat() {
    return zodTextFormat(briefingCompositionSchema, 'briefing');
  }

  /** An answer can parse and still say nothing: the opening, every action and the closing are empty or only whitespace. That is `unreadable`, while content without an opening is `noOpening`. */
  private static hasNothingReadable(linked: BriefingLinkedText): boolean {
    return (
      linked.opening.segments.length === 0 &&
      linked.actions.length === 0 &&
      linked.closing.segments.length === 0
    );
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

  private static incompleteReason(
    response: Response,
  ): BriefingWriteFailureReason | null {
    if (response.status === 'incomplete') {
      return response.incomplete_details?.reason === 'max_output_tokens'
        ? 'ceiling'
        : 'incomplete';
    }
    return response.status === 'completed' ? null : 'incomplete';
  }

  private static refusalOf(response: Response): string | null {
    for (const item of response.output) {
      if (item.type !== 'message') continue;
      for (const part of item.content) {
        if (part.type === 'refusal') return part.refusal;
      }
    }
    return null;
  }

  private static textOf(response: Response): string {
    return response.output
      .flatMap((item) => (item.type === 'message' ? item.content : []))
      .flatMap((part) => (part.type === 'output_text' ? [part.text] : []))
      .join('');
  }
}
