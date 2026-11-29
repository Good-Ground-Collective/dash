import {
  GithubJobLogExcerpt,
  logTailLines,
} from '#src/services/github-check-job-logs/github-job-log-excerpt.ts';
import { GithubJobLogLines } from '#src/services/github-check-job-logs/github-job-log-lines.ts';
import { GithubJobLogMarkers } from '#src/services/github-check-job-logs/github-job-log-markers.ts';
import type { NamedSteps } from '#src/services/github-check-job-logs/github-job-log-types.ts';

/**
 * The end of one step's log, cut out of the log of the whole job. GitHub reports step times
 * to the second, so shared seconds require runner markers to attribute their lines to the
 * failing step.
 */
export class GithubWholeJobLogExcerpt {
  static tail(props: NamedSteps & { log: string }): string[] | null {
    const lines = GithubJobLogLines.parse(props.log);
    const unsharedLines = GithubJobLogLines.within({ ...props, lines });
    const candidateLines = GithubJobLogLines.within({
      step: props.step,
      lines,
    });
    const markerAttributed =
      unsharedLines.length === candidateLines.length
        ? []
        : GithubJobLogMarkers.markerAttributed({
            ...props,
            candidateLines,
            lines,
            unsharedLines,
          });
    const attributed = new Set([...unsharedLines, ...markerAttributed]);
    const trimmed = GithubJobLogLines.withoutTrailingBlanks(
      candidateLines.filter((line) => attributed.has(line)),
    );

    const tail = GithubJobLogExcerpt.bounded(
      trimmed.slice(-logTailLines).map(({ text }) => text),
    );
    return tail.length === 0 ? null : tail;
  }
}
