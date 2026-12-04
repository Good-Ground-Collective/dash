import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** A refused re-evaluation, with what the two refusals that carry more than a message add to it. */
export class ReviewPicksRefusal extends MissionControlError {
  override name = 'ReviewPicksRefusal';
  /** Set for `REVIEW_PICKS_RATE_LIMITED`, from the `retry-after` header. */
  readonly retryAfterSeconds: number | null;
  /** Set for `REVIEW_PICKS_BUDGET_USED`, from the body. */
  readonly resetsAt: Date | null;

  constructor(props: {
    cause: MissionControlError;
    retryAfterSeconds: number | null;
    resetsAt: Date | null;
  }) {
    super({
      path: 'review-picks',
      status: props.cause.status,
      code: props.cause.code,
      message: props.cause.message,
    });
    this.retryAfterSeconds = props.retryAfterSeconds;
    this.resetsAt = props.resetsAt;
  }
}
