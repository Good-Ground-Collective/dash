import OpenAI from 'openai';

import type { BriefingTokens } from '#src/briefing/contracts/briefing-written.ts';
import { BriefingCost } from '#src/briefing/services/briefing-cost/briefing-cost.ts';
import type { MentionDecision } from '#src/mentions/contracts/mention-decision.ts';
import {
  type MentionDecisionResponse,
  mentionDecisionResponseSchema,
} from '#src/mentions/contracts/mention-decision-response.ts';
import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';
import {
  actionableQuestionName,
  mentionDecisionQuestions,
  urgencyLevelCount,
  urgencyQuestionName,
} from '#src/mentions/definitions/mention-decision-questions/mention-decision-questions.ts';
import { MentionClassificationFailedError } from '#src/mentions/errors.ts';
import {
  type OpenAiMentionClassifierProps,
  openAiMentionClassifierPropsSchema,
} from '#src/mentions/services/mention-classifier/mention-classifier-props.ts';

const bytesPerToken = 3;
const noTokens: BriefingTokens = {
  input: 0,
  cachedInput: 0,
  output: 0,
  reasoning: 0,
};

export interface MentionClassifier {
  /** Judges the text built by `MentionDecisionInput`. Throws `MentionClassificationFailedError`, carrying what the call cost, when no usable answer came back. */
  classify(input: string): Promise<MentionDecision>;
  /** The most one call can cost: the longest input with every token uncached. */
  worstCaseCostMicroUsd(): number;
}

/**
 * Judges mentions with OpenAI's Decisions API, `POST /v1/decisions`: one predicate question
 * for whether the mention asks something of the person and one score question for how
 * urgent it is. The API charges input tokens only. Retrying belongs to the caller, so the
 * client is built without retries. A refused question fails the call, as does any body that
 * is not the documented shape.
 */
export class OpenAiMentionClassifier implements MentionClassifier {
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly timeoutMilliseconds: number;
  private readonly prices: {
    inputUsdPerMTok: number;
    cachedInputUsdPerMTok: number;
  };

  constructor(props: OpenAiMentionClassifierProps) {
    const { client, settings, timeoutMilliseconds } =
      openAiMentionClassifierPropsSchema.parse(props);
    this.client = client;
    this.timeoutMilliseconds = timeoutMilliseconds;
    this.model = settings.model;
    this.prices = settings.prices;
  }

  async classify(input: string): Promise<MentionDecision> {
    return this.decisionOf(await this.send(input));
  }

  /** Counts UTF-8 bytes at three per token, with the questions that go with every request. */
  worstCaseCostMicroUsd(): number {
    const questionBytes = Buffer.byteLength(
      JSON.stringify(mentionDecisionQuestions),
      'utf8',
    );
    return BriefingCost.ceiling({
      inputTokens: Math.ceil(
        (mentionClassificationLimits.maxInputBytes + questionBytes) /
          bytesPerToken,
      ),
      maxOutputTokens: 0,
      prices: { ...this.prices, outputUsdPerMTok: 0 },
    });
  }

  private decisionOf(response: MentionDecisionResponse): MentionDecision {
    const costMicroUsd = BriefingCost.price({
      tokens: response.tokens,
      prices: { ...this.prices, outputUsdPerMTok: 0 },
    });
    const fail = (reason: 'refused' | 'unreadable') =>
      new MentionClassificationFailedError({
        reason,
        model: response.model,
        tokens: response.tokens,
        costMicroUsd,
      });

    if (response.answers.some(({ type }) => type === 'refusal')) {
      throw fail('refused');
    }
    const actionable = response.answers.find(
      (answer) =>
        answer.type === 'predicate' && answer.name === actionableQuestionName,
    );
    const urgency = response.answers.find(
      (answer) =>
        answer.type === 'score' && answer.name === urgencyQuestionName,
    );
    if (actionable?.type !== 'predicate' || urgency?.type !== 'score') {
      throw fail('unreadable');
    }

    return {
      model: response.model,
      actionableProbability: actionable.probability,
      urgencyScore: urgency.score,
      urgencyProbabilities: OpenAiMentionClassifier.levelProbabilities(
        urgency.probabilities,
      ),
      urgency: Math.min(
        urgencyLevelCount,
        Math.max(1, Math.round(urgency.score) + 1),
      ),
      tokens: response.tokens,
      costMicroUsd,
    };
  }

  /** A timed-out request may still finish and be billed, so it is charged at the worst case. */
  private async send(input: string): Promise<MentionDecisionResponse> {
    let body: unknown;
    try {
      body = await this.client.post<unknown>('/decisions', {
        body: {
          model: this.model,
          input,
          questions: mentionDecisionQuestions,
        },
        timeout: this.timeoutMilliseconds,
      });
    } catch (error) {
      if (!(error instanceof OpenAI.APIError)) throw error;
      const timedOut = error instanceof OpenAI.APIConnectionTimeoutError;
      throw new MentionClassificationFailedError({
        reason: 'provider',
        model: timedOut ? this.model : null,
        tokens: noTokens,
        costMicroUsd: timedOut ? this.worstCaseCostMicroUsd() : 0,
        cause: error,
      });
    }

    const parsed = mentionDecisionResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new MentionClassificationFailedError({
        reason: 'unreadable',
        model: this.model,
        tokens: noTokens,
        costMicroUsd: 0,
        cause: parsed.error,
      });
    }
    return parsed.data;
  }

  /** Builds the classifier on its own OpenAI client: no retries, since the caller owns them. */
  static fromSettings(
    settings: OpenAiMentionClassifierProps['settings'] & { apiKey: string },
  ): OpenAiMentionClassifier {
    const client = new OpenAI({
      apiKey: settings.apiKey,
      maxRetries: 0,
      timeout: mentionClassificationLimits.requestTimeoutMilliseconds,
    });
    return new OpenAiMentionClassifier({ client, settings });
  }

  /** One probability per urgency level, lowest first, or `null` when the response left out any level. */
  private static levelProbabilities(
    probabilities: { value: number; probability: number }[] | undefined,
  ): number[] | null {
    if (probabilities === undefined) return null;
    const levels: number[] = [];
    for (let level = 0; level < urgencyLevelCount; level += 1) {
      const entry = probabilities.find(({ value }) => value === level);
      if (entry === undefined) return null;
      levels.push(entry.probability);
    }
    return levels;
  }
}
