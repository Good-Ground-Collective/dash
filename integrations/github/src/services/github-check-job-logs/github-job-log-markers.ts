import type { GithubJobStep } from '#src/contracts/github-job-response.ts';
import {
  GithubJobLogLines,
  type LogLine,
} from '#src/services/github-check-job-logs/github-job-log-lines.ts';

const groupStart = '##[group]';
const groupEnd = '##[endgroup]';
const stepStart = '##[debug]Starting: ';
const stepEnd = '##[debug]Finishing: ';
const postStepStart = 'Post job cleanup.';
const actionEnd = '##[end-action ';
const runnerGroup = /^(?:Post )?Run /u;
const runnerExit =
  /^##\[error\]Process completed with exit code -?[1-9]\d*\.$/u;

export type NamedSteps = {
  step: Pick<GithubJobStep, 'name' | 'startedAt' | 'completedAt'>;
  previousStep?: Pick<GithubJobStep, 'name' | 'completedAt'> | undefined;
  nextStep?: Pick<GithubJobStep, 'name' | 'startedAt'> | undefined;
};

interface LogGroup {
  first: LogLine;
  last: LogLine;
  title: string;
}

/** The lines of a step that the runner's own markers, not only the step's times, attribute to it. */
export class GithubJobLogMarkers {
  static markerAttributed(
    props: NamedSteps & {
      candidateLines: readonly LogLine[];
      lines: readonly LogLine[];
      unsharedLines: readonly LogLine[];
    },
  ): LogLine[] {
    const { lines, candidateLines, step } = props;
    const name = GithubJobLogMarkers.runName(step.name);
    if (
      [props.previousStep?.name, props.nextStep?.name].some(
        (other) =>
          other !== undefined && GithubJobLogMarkers.runName(other) === name,
      )
    ) {
      return [];
    }

    const debug = GithubJobLogMarkers.debugSpan({
      candidateLines,
      name: step.name,
    });
    if (debug.length > 0) {
      return debug;
    }

    const firstSecond = GithubJobLogLines.second(step.startedAt);
    const lastSecond = GithubJobLogLines.second(step.completedAt);
    const names = GithubJobLogMarkers.groups(lines).filter(
      ({ first, last, title }) =>
        GithubJobLogLines.inSecond(first, firstSecond) &&
        (last.time ?? Infinity) < lastSecond + 1000 &&
        runnerGroup.test(title) &&
        GithubJobLogMarkers.runName(title) === name,
    );
    const [group] = names;
    return names.length === 1 && group !== undefined
      ? GithubJobLogMarkers.namedGroup({ ...props, group })
      : [];
  }

  private static debugSpan(props: {
    candidateLines: readonly LogLine[];
    name: string;
  }): LogLine[] {
    const { candidateLines, name } = props;
    const starts = ({ text }: LogLine) => text === stepStart + name;
    const ends = ({ text }: LogLine) => text === stepEnd + name;
    const start = candidateLines.findIndex(starts);
    const end = candidateLines.findIndex(ends);

    return start >= 0 &&
      end > start &&
      start === candidateLines.findLastIndex(starts) &&
      end === candidateLines.findLastIndex(ends)
      ? candidateLines.slice(start, end + 1)
      : [];
  }

  /** The runner closes its command-details group before the command writes stdout or exits. */
  private static namedGroup(
    props: NamedSteps & {
      group: LogGroup;
      candidateLines: readonly LogLine[];
      unsharedLines: readonly LogLine[];
    },
  ): LogLine[] {
    const { group, candidateLines, unsharedLines, nextStep, step } = props;
    const start = candidateLines.indexOf(group.first);
    const close = candidateLines.indexOf(group.last);
    const next = candidateLines.findIndex(
      ({ text }, index) =>
        index > close &&
        GithubJobLogMarkers.isFollowingStep(text, nextStep?.name),
    );
    const nextStart = nextStep?.startedAt;
    const endIsUnshared =
      nextStart == null ||
      GithubJobLogLines.second(nextStart) >
        GithubJobLogLines.second(step.completedAt);
    const limit = next < 0 ? candidateLines.length : next;
    if (endIsUnshared) {
      return candidateLines.slice(start, limit);
    }

    const end = Math.max(
      close,
      candidateLines.indexOf(unsharedLines.at(-1) ?? group.last),
    );
    const exit = GithubJobLogMarkers.confirmedExit({
      lines: candidateLines,
      after: close,
      before: next,
    });
    const last = Math.max(end, exit);
    const closing =
      exit >= 0 && candidateLines[exit + 1]?.text.startsWith(actionEnd) === true
        ? exit + 1
        : last;
    return candidateLines.slice(start, Math.min(limit, closing + 1));
  }

  private static isFollowingStep(
    text: string,
    name: string | undefined,
  ): boolean {
    if (text.startsWith(stepStart) || text === postStepStart) {
      return true;
    }
    if (!text.startsWith(groupStart)) {
      return false;
    }

    const title = text.slice(groupStart.length);
    return (
      title === postStepStart ||
      (name !== undefined &&
        GithubJobLogMarkers.runName(title) ===
          GithubJobLogMarkers.runName(name))
    );
  }

  private static confirmedExit(props: {
    lines: readonly LogLine[];
    after: number;
    before: number;
  }): number {
    const { lines, after, before } = props;
    const limit = before < 0 ? lines.length : before;
    const ends = ({ text }: LogLine, index: number) =>
      index > after && index < limit && runnerExit.test(text);
    const exit = lines.findIndex(ends);
    const complete =
      before >= 0 ||
      exit === lines.findLastIndex(({ text }) => text.trim() !== '');
    return complete && exit === lines.findLastIndex(ends) ? exit : -1;
  }

  private static runName(title: string): string {
    return title.replace(/^Run /u, '').trim().toLowerCase();
  }

  private static groups(lines: readonly LogLine[]): LogGroup[] {
    const groups: LogGroup[] = [];
    const openings: LogLine[] = [];
    for (const line of lines) {
      if (line.text.startsWith(groupStart)) {
        openings.push(line);
      } else if (line.text === groupEnd) {
        const first = openings.pop();
        if (first !== undefined && openings.length === 0) {
          groups.push({
            first,
            last: line,
            title: first.text.slice(groupStart.length),
          });
        }
      }
    }
    return groups;
  }
}
