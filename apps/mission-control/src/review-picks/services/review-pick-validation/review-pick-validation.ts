import type { ReviewPickRawAnswer } from '#src/review-picks/contracts/review-pick-answer.ts';
import type { ReviewPick } from '#src/review-picks/contracts/review-pick-set.ts';
import { reviewPickLimits } from '#src/review-picks/definitions/review-pick-limits/review-pick-limits.ts';
import type { ReviewPickRefTarget } from '#src/review-picks/services/review-pick-input/review-pick-input.ts';

/** The picks that were kept, and how many of the model's picks were not. */
export interface KeptReviewPicks {
  picks: ReviewPick[];
  dropped: number;
}

/** Keeps only the picks that point at a real hunk of the diff the model was shown. */
export class ReviewPickValidation {
  /**
   * Drops a pick whose ref is unknown or already picked or whose reason is empty once trimmed and stripped of NUL, trims each reason, keeps the first five
   * and counts every pick of the answer that was not kept.
   */
  static keep(props: {
    answer: ReviewPickRawAnswer;
    refs: ReadonlyMap<string, ReviewPickRefTarget>;
  }): KeptReviewPicks {
    const seen = new Set<string>();
    const picks: ReviewPick[] = [];

    for (const { ref, reason } of props.answer.picks) {
      const target = props.refs.get(ref);
      if (target === undefined || seen.has(ref)) continue;
      if (picks.length >= reviewPickLimits.maxPicks) continue;

      const trimmed = ReviewPickValidation.trimmed(reason);
      if (trimmed === '') continue;

      seen.add(ref);
      picks.push(ReviewPickValidation.pickOf({ target, reason: trimmed }));
    }

    return { picks, dropped: props.answer.picks.length - picks.length };
  }

  private static pickOf(props: {
    target: ReviewPickRefTarget;
    reason: string;
  }): ReviewPick {
    const { file, hunk } = props.target;
    return {
      path: file.path,
      hunkId: hunk.id,
      header: hunk.header,
      newStart: hunk.newStart,
      newEnd: hunk.newStart + Math.max(hunk.newLines, 1) - 1,
      reason: props.reason,
      lines: hunk.lines
        .slice(0, reviewPickLimits.maxSnapshotLines)
        .map(({ kind, text }) => ({
          kind,
          text: ReviewPickValidation.withoutNul(text),
        })),
      moreLines: Math.max(
        hunk.lines.length - reviewPickLimits.maxSnapshotLines,
        0,
      ),
    };
  }

  private static trimmed(reason: string): string {
    return Array.from(ReviewPickValidation.withoutNul(reason).trim())
      .slice(0, reviewPickLimits.maxReasonCharacters)
      .join('')
      .trimEnd();
  }

  /** Postgres jsonb rejects NUL, so it is stripped from every string that gets stored. */
  private static withoutNul(text: string): string {
    return text.replaceAll('\u0000', '');
  }
}
