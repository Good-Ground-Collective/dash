import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type {
  ReviewPick,
  ReviewPicksReport,
} from '#lib/api/review-picks/review-picks-contracts.ts';
import { ReviewPicksRefusal } from '#lib/api/review-picks/review-picks-errors.ts';
import { PullLinePicks } from '#lib/pull-view/picks/pull-line-picks.ts';
import type { PullPicksState } from '#lib/pull-view/pull-view-types.ts';

export const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

export class Sample {
  static pick(overrides: Partial<ReviewPick> = {}): ReviewPick {
    return {
      path: 'src/cart.ts',
      header: '@@ -38,6 +40,13 @@',
      newStart: 40,
      newEnd: 52,
      reason: 'Changes how totals are rounded.',
      lines: [
        { kind: 'context', text: 'const total = sum(items);' },
        { kind: 'removed', text: 'return total;' },
        { kind: 'added', text: 'return round(total);' },
      ],
      moreLines: 0,
      ...overrides,
    };
  }

  static report(
    overrides: Partial<ReviewPicksReport> & {
      set?: Partial<NonNullable<ReviewPicksReport['picks']>>;
    } = {},
  ): ReviewPicksReport {
    const { set, ...rest } = overrides;
    return {
      configured: true,
      budget: {
        reached: false,
        resetsAt: new Date('2027-01-01T05:00:00Z'),
      },
      stoppedBecause: null,
      headSha: sha,
      picks: {
        status: 'picked',
        headSha: sha,
        outdated: false,
        pickedAt: new Date('2026-12-04T10:00:00Z'),
        truncated: false,
        picks: [Sample.pick()],
        ...set,
      },
      ...rest,
    };
  }

  static view(
    state: PullPicksState,
    repositoryUrl = 'https://github.com/acme-labs/api',
  ): PullLinePicks {
    return new PullLinePicks({
      state,
      timeZone: 'America/New_York',
      repositoryUrl,
    });
  }

  static loaded(
    overrides: Parameters<typeof Sample.report>[0] = {},
    repositoryUrl?: string,
  ): PullLinePicks {
    return Sample.view(
      { status: 'loaded', report: Sample.report(overrides) },
      repositoryUrl,
    );
  }

  static refusal(props: {
    status: number;
    code: string;
    retryAfterSeconds?: number | null;
    resetsAt?: Date | null;
  }): ReviewPicksRefusal {
    return new ReviewPicksRefusal({
      cause: new MissionControlError({
        path: 'review-picks',
        status: props.status,
        code: props.code,
      }),
      retryAfterSeconds: props.retryAfterSeconds ?? null,
      resetsAt: props.resetsAt ?? null,
    });
  }
}
