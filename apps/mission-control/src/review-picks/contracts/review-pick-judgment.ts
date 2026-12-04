import type {
  ReviewPick,
  ReviewPickFailureReason,
} from '#src/review-picks/contracts/review-pick-set.ts';
import type { OpenAiTokens } from '#src/spend/contracts/openai-spend.ts';

/** What the model call cost, as the provider reported it. */
export interface ReviewPickCall {
  model: string | null;
  tokens: OpenAiTokens;
  costMicroUsd: number;
}

/** How picking the lines of one pull request went. Plain data, so a durable step can keep it. */
export type ReviewPickJudgment =
  | { status: 'not_configured' }
  | { status: 'budget_reached' }
  | { status: 'empty'; headSha: string; truncated: boolean }
  | ({
      status: 'picked';
      headSha: string;
      truncated: boolean;
      picks: ReviewPick[];
      dropped: number;
    } & ReviewPickCall)
  | ({
      status: 'failed';
      headSha: string;
      truncated: boolean;
      reason: ReviewPickFailureReason;
    } & ReviewPickCall);
