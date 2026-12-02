import type { MentionVerdict } from '#src/mentions/contracts/mention-verdict.ts';

/** When a mention that already has a verdict is judged again. */
export class MentionRetryRule {
  /** Minutes a failed call waits, before doubling for each earlier failure. */
  static readonly FAILED_RETRY_MINUTES = 5;
  /** Minutes a mention shown unjudged for want of a key or budget waits. */
  static readonly UNJUDGED_RETRY_MINUTES = 30;

  /** Whether the mention is due to be judged, given its verdict or `null` when it has none. A mention never judged is always due. A failed call waits 5 minutes doubled for each failure so far, and is given up on once it has failed `maxFailedAttempts` times. A mention shown unjudged for want of a key or budget waits 30 minutes. With `retryUnjudged` off, every mention that already has a verdict is left alone. */
  static isDue(props: {
    verdict: Pick<
      MentionVerdict,
      'outcome' | 'fallbackReason' | 'attempts' | 'decidedAt'
    > | null;
    now: Date;
    maxFailedAttempts: number;
    retryUnjudged: boolean;
  }): boolean {
    const { verdict } = props;
    if (verdict === null || verdict.outcome === 'classified') {
      return true;
    }
    if (!props.retryUnjudged) {
      return false;
    }
    const waited = props.now.getTime() - verdict.decidedAt.getTime();
    if (verdict.fallbackReason === 'failed') {
      return (
        verdict.attempts < props.maxFailedAttempts &&
        waited >=
          MentionRetryRule.FAILED_RETRY_MINUTES * 2 ** verdict.attempts * 60_000
      );
    }
    return waited >= MentionRetryRule.UNJUDGED_RETRY_MINUTES * 60_000;
  }
}
