import { z } from 'zod';
import type { MissionControlError } from '#lib/api/mission-control-error.ts';
import type {
  ReviewPick,
  ReviewPicksReport,
  ReviewPickSet,
} from '#lib/api/review-picks/review-picks-contracts.ts';
import { ReviewPicksRefusal } from '#lib/api/review-picks/review-picks-errors.ts';
import { PullLinePicksWording } from '#lib/pull-view/picks/pull-line-picks-wording.ts';
import type { PullPicksState } from '#lib/pull-view/pull-view-types.ts';

const shortShaLength = 7;
const githubHost = 'github.com';
const linePrefixes = { context: ' ', added: '+', removed: '-' } as const;

export const pullLinePicksPropsSchema = z.object({
  state: z.custom<PullPicksState>(),
  timeZone: z
    .string()
    .min(1)
    .describe('The IANA zone the person’s dates are worded in.'),
  repositoryUrl: z
    .string()
    .describe(
      'The repository’s page on GitHub, which the file links are built from.',
    ),
});

export type PullLinePicksProps = z.input<typeof pullLinePicksPropsSchema>;

/** One line of a picked hunk, with the sign that carries its kind without colour. */
export interface PickedLine {
  kind: 'context' | 'added' | 'removed';
  sign: string;
  text: string;
}

/** A sentence beside the commit the picks were made at. */
export interface PickNote {
  text: string;
  warns: boolean;
}

/** One picked hunk as the panel shows it. */
export interface PickedHunk {
  key: string;
  path: string;
  /** Such as “lines 40–52”. `null` when the hunk has no lines in the new file. */
  range: string | null;
  reason: string;
  lines: PickedLine[];
  /** Such as “+4 more lines”. `null` when the whole hunk is shown. */
  more: string | null;
  /** The file at the commit the lines were picked at. `null` when the repository or the path can't be trusted to build a GitHub link. */
  githubUrl: string | null;
}

/** What the Read these lines panel shows and says for the picks it holds. */
export class PullLinePicks {
  private readonly state: PullPicksState;
  private readonly timeZone: string;
  private readonly repositoryUrl: string;

  constructor(props: PullLinePicksProps) {
    const valid = pullLinePicksPropsSchema.parse(props);
    this.state = valid.state;
    this.timeZone = valid.timeZone;
    this.repositoryUrl = valid.repositoryUrl;
  }

  /** The quiet notice for a read that failed. `null` when the picks were read. */
  get notice(): string | null {
    return this.state.status === 'failed' ? this.state.message : null;
  }

  /** The line that says why there are no hunks to show. `null` when there are hunks, or when picks being off says it. */
  get emptyLine(): string | null {
    const report = this.report;
    if (report === null) return null;
    const set = report.picks;
    if (set === null) {
      return report.stoppedBecause === 'not_configured'
        ? null
        : PullLinePicksWording.noPicksYet();
    }
    if (set.status === 'failed') return PullLinePicksWording.failed();
    if (set.status === 'empty' || set.picks.length === 0) {
      return PullLinePicksWording.nothingToPick();
    }
    return null;
  }

  /** Such as “Picked at a1b2c3d”. `null` before any picks. */
  get pickedAt(): string | null {
    const set = this.set;
    return set === null
      ? null
      : PullLinePicksWording.pickedAt(PullLinePicks.shortSha(set.headSha));
  }

  /** When the picks were made, as a timestamp, for telling a new set from the one the panel held. `null` before any picks. */
  get pickedAtTime(): number | null {
    return this.set?.pickedAt.getTime() ?? null;
  }

  /** What to say beside the commit: that the pull request moved on, which is worth a warning, and that only part of the diff was read. */
  get notes(): PickNote[] {
    const set = this.set;
    if (set === null) return [];
    return [
      ...(set.outdated
        ? [{ text: PullLinePicksWording.movedOn(), warns: true }]
        : []),
      ...(set.truncated
        ? [{ text: PullLinePicksWording.partOfDiff(), warns: false }]
        : []),
    ];
  }

  /** Why picking is stopped: the budget with its reset date, or no key. `null` while picking runs. */
  get stoppedNote(): string | null {
    const report = this.report;
    if (report === null) return null;
    if (report.stoppedBecause === 'monthly_budget_used') {
      return PullLinePicksWording.paused(this.day(report.budget.resetsAt));
    }
    return report.stoppedBecause === 'not_configured'
      ? PullLinePicksWording.off()
      : null;
  }

  /** Whether the panel offers Re-evaluate at all: not without an OpenAI key, or before the picks were read. */
  get offersReEvaluate(): boolean {
    return this.report?.configured === true;
  }

  get canReEvaluate(): boolean {
    return this.offersReEvaluate && this.report?.stoppedBecause === null;
  }

  get hunks(): PickedHunk[] {
    const set = this.set;
    if (set === null) return [];
    return set.picks.map((pick, index) => this.hunk({ pick, index, set }));
  }

  private get report(): ReviewPicksReport | null {
    return this.state.status === 'loaded' ? this.state.report : null;
  }

  private get set(): ReviewPickSet | null {
    return this.report?.picks ?? null;
  }

  /** Why Re-evaluate was refused, in words for the person who pressed it. */
  refusal(error: MissionControlError | null): string {
    if (error === null) return PullLinePicksWording.notStarted();
    if (error.status === 401) return PullLinePicksWording.signedOut();
    if (error.status === 404) return PullLinePicksWording.pullUnknown();
    if (error.code === 'REVIEW_PICKS_RATE_LIMITED') {
      return PullLinePicksWording.rateLimited(
        error instanceof ReviewPicksRefusal ? error.retryAfterSeconds : null,
      );
    }
    if (error.code === 'REVIEW_PICKS_NOT_CONFIGURED') {
      return PullLinePicksWording.off();
    }
    if (error.code === 'REVIEW_PICKS_BUDGET_USED') {
      const resets =
        error instanceof ReviewPicksRefusal ? error.resetsAt : null;
      return resets === null
        ? PullLinePicksWording.paused('next month')
        : PullLinePicksWording.paused(this.day(resets));
    }
    return PullLinePicksWording.notStarted();
  }

  private hunk(props: {
    pick: ReviewPick;
    index: number;
    set: ReviewPickSet;
  }): PickedHunk {
    const { pick, index, set } = props;
    return {
      key: `${index}:${pick.path}:${pick.newStart}`,
      path: pick.path,
      range: PullLinePicksWording.lineRange({
        start: pick.newStart,
        end: pick.newEnd,
      }),
      reason: pick.reason,
      lines: pick.lines.map((line) => ({
        kind: line.kind,
        sign: linePrefixes[line.kind],
        text: line.text,
      })),
      more:
        pick.moreLines > 0
          ? PullLinePicksWording.moreLines(pick.moreLines)
          : null,
      githubUrl: PullLinePicks.fileUrl({
        repositoryUrl: this.repositoryUrl,
        sha: set.headSha,
        pick,
      }),
    };
  }

  /** A day and month such as “1 January”, in the person's time zone. A zone the runtime doesn't know reads as UTC. */
  private day(when: Date): string {
    try {
      return PullLinePicks.dayFormat(this.timeZone).format(when);
    } catch {
      return PullLinePicks.dayFormat('UTC').format(when);
    }
  }

  private static dayFormat(timeZone: string): Intl.DateTimeFormat {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'long',
      timeZone,
    });
  }

  private static shortSha(sha: string): string {
    return sha.slice(0, shortShaLength);
  }

  /**
   * The file on GitHub at the commit the lines were picked at, anchored on the picked lines.
   * The host and the two-part repository path must be github.com's, and every path segment
   * is encoded and may not climb out of the repository, so a pick can only ever link inside it.
   * A hunk with no new lines at line 0 deletes the whole file, which has no page at that commit, so it gets no link.
   */
  private static fileUrl(props: {
    repositoryUrl: string;
    sha: string;
    pick: ReviewPick;
  }): string | null {
    const { newStart, newEnd } = props.pick;
    if (newStart === 0 && newEnd === 0) return null;
    const repository = URL.parse(props.repositoryUrl);
    const segments = props.pick.path.split('/');
    const climbs = segments.some((part) => ['', '.', '..'].includes(part));
    if (
      repository === null ||
      repository.protocol !== 'https:' ||
      repository.hostname !== githubHost ||
      !/^\/[^/]+\/[^/]+\/?$/u.test(repository.pathname) ||
      !/^[0-9a-f]{7,64}$/iu.test(props.sha) ||
      climbs
    ) {
      return null;
    }

    const repositoryPath = repository.pathname.replace(/\/$/u, '');
    const file = segments.map((part) => encodeURIComponent(part)).join('/');
    const anchor =
      newStart < 1
        ? ''
        : newEnd > newStart
          ? `#L${newStart}-L${newEnd}`
          : `#L${newStart}`;
    return `https://${githubHost}${repositoryPath}/blob/${props.sha}/${file}${anchor}`;
  }
}
