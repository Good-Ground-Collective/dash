import { stripVTControlCharacters } from 'node:util';

import type { GithubJobStep } from '#src/contracts/github-job-response.ts';
import {
  GithubJobLogExcerpt,
  logTailLines,
} from '#src/services/github-check-job-logs/github-job-log-excerpt.ts';

const timestampedLine =
  /^(?<time>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) ?(?<text>.*)$/u;
const groupStart = '##[group]';
const groupEnd = '##[endgroup]';
const stepStart = '##[debug]Starting: ';
const stepEnd = '##[debug]Finishing: ';
const postStepStart = 'Post job cleanup.';
const actionEnd = '##[end-action ';
const runnerGroup = /^(?:Post )?Run /u;
const runnerExit =
  /^##\[error\]Process completed with exit code -?[1-9]\d*\.$/u;

type StepBoundary = Partial<Pick<GithubJobStep, 'name'>>;
type StepTiming = {
  step: Pick<GithubJobStep, 'startedAt' | 'completedAt'> & StepBoundary;
  previousStep?:
    (Pick<GithubJobStep, 'completedAt'> & StepBoundary) | undefined;
  nextStep?: (Pick<GithubJobStep, 'startedAt'> & StepBoundary) | undefined;
};

interface LogLine {
  time: number | null;
  text: string;
}

interface LogGroup {
  first: LogLine;
  last: LogLine;
  title: string;
}

/**
 * The end of one step's log, cut out of the log of the whole job. GitHub reports step times
 * to the second, so shared seconds require runner markers to attribute their lines to the
 * failing step.
 */
export class GithubWholeJobLogExcerpt {
  static tail(props: StepTiming & { log: string }): string[] | null {
    const lines = GithubWholeJobLogExcerpt.parse(props.log);
    const timed = GithubWholeJobLogExcerpt.within({ ...props, lines });
    const possible = GithubWholeJobLogExcerpt.within({
      step: props.step,
      lines,
    });
    const marked =
      timed.length === possible.length
        ? []
        : GithubWholeJobLogExcerpt.marked({ ...props, possible, lines, timed });
    const attributed = new Set([...timed, ...marked]);
    const trimmed = GithubWholeJobLogExcerpt.withoutTrailingBlanks(
      possible.filter((line) => attributed.has(line)),
    );

    const tail = GithubJobLogExcerpt.bounded(
      trimmed.slice(-logTailLines).map(({ text }) => text),
    );
    return tail.length === 0 ? null : tail;
  }

  private static marked(
    props: StepTiming & {
      possible: readonly LogLine[];
      lines: readonly LogLine[];
      timed: readonly LogLine[];
    },
  ): LogLine[] {
    const { lines, possible, step } = props;
    if (step.name === undefined) {
      return GithubWholeJobLogExcerpt.onlyFailedGroup({
        ...props,
        groups: GithubWholeJobLogExcerpt.groups(lines),
      });
    }

    const name = GithubWholeJobLogExcerpt.runName(step.name);
    if (
      [props.previousStep?.name, props.nextStep?.name].some(
        (other) =>
          other !== undefined &&
          GithubWholeJobLogExcerpt.runName(other) === name,
      )
    ) {
      return [];
    }

    const debug = GithubWholeJobLogExcerpt.debugSpan({
      possible,
      name: step.name,
    });
    if (debug.length > 0) {
      return debug;
    }

    const firstSecond = GithubWholeJobLogExcerpt.second(step.startedAt);
    const lastSecond = GithubWholeJobLogExcerpt.second(step.completedAt);
    const groups = GithubWholeJobLogExcerpt.groups(lines);
    const names = groups.filter(
      ({ first, last, title }) =>
        GithubWholeJobLogExcerpt.inSecond(first, firstSecond) &&
        (last.time ?? Infinity) < lastSecond + 1000 &&
        runnerGroup.test(title) &&
        GithubWholeJobLogExcerpt.runName(title) === name,
    );
    const [group] = names;
    return names.length === 1 && group !== undefined
      ? GithubWholeJobLogExcerpt.namedGroup({ ...props, group })
      : [];
  }

  private static debugSpan(props: {
    possible: readonly LogLine[];
    name: string;
  }): LogLine[] {
    const { possible, name } = props;
    const starts = ({ text }: LogLine) => text === stepStart + name;
    const ends = ({ text }: LogLine) => text === stepEnd + name;
    const start = possible.findIndex(starts);
    const end = possible.findIndex(ends);

    return start >= 0 &&
      end > start &&
      start === possible.findLastIndex(starts) &&
      end === possible.findLastIndex(ends)
      ? possible.slice(start, end + 1)
      : [];
  }

  /** The runner closes its command-details group before the command writes stdout or exits. */
  private static namedGroup(
    props: StepTiming & {
      group: LogGroup;
      possible: readonly LogLine[];
      timed: readonly LogLine[];
    },
  ): LogLine[] {
    const { group, possible, timed, nextStep, step } = props;
    const start = possible.indexOf(group.first);
    const close = possible.indexOf(group.last);
    const next = possible.findIndex(
      ({ text }, index) =>
        index > close &&
        GithubWholeJobLogExcerpt.isFollowingStep(text, nextStep?.name),
    );
    const nextStart = nextStep?.startedAt;
    const endIsUnshared =
      nextStart == null ||
      GithubWholeJobLogExcerpt.second(nextStart) >
        GithubWholeJobLogExcerpt.second(step.completedAt);
    const limit = next < 0 ? possible.length : next;
    if (endIsUnshared) {
      return possible.slice(start, limit);
    }

    const end = Math.max(close, possible.indexOf(timed.at(-1) ?? group.last));
    const exit = GithubWholeJobLogExcerpt.confirmedExit({
      lines: possible,
      after: close,
      before: next,
    });
    const last = Math.max(end, exit);
    const closing =
      exit >= 0 && possible[exit + 1]?.text.startsWith(actionEnd) === true
        ? exit + 1
        : last;
    return possible.slice(start, Math.min(limit, closing + 1));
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
      (name === undefined && runnerGroup.test(title)) ||
      title === postStepStart ||
      (name !== undefined &&
        GithubWholeJobLogExcerpt.runName(title) ===
          GithubWholeJobLogExcerpt.runName(name))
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

  /** An unnamed step can only use a self-contained failure group in its single recorded second. */
  private static onlyFailedGroup(props: {
    possible: readonly LogLine[];
    groups: readonly LogGroup[];
    step: StepTiming['step'];
  }): LogLine[] {
    const { possible, groups, step } = props;
    if (
      GithubWholeJobLogExcerpt.second(step.startedAt) !==
      GithubWholeJobLogExcerpt.second(step.completedAt)
    ) {
      return [];
    }
    const content = possible.filter(({ text }) => text.trim() !== '');
    const group = groups.find(
      ({ first, last }) => first === content[0] && last === content.at(-1),
    );
    if (group === undefined || !group.title.startsWith('Run ')) {
      return [];
    }

    const inside = possible.slice(
      possible.indexOf(group.first),
      possible.indexOf(group.last) + 1,
    );
    const body = inside.slice(1, -1);
    const hasDetails = body.some(({ text }) =>
      /^\s*(?:shell|with|env):/u.test(text),
    );
    const hasFailure = body.some(({ text }) =>
      /(?:^##\[error\]|\bfailed[.!]?$)/iu.test(text.trim()),
    );
    return !hasDetails && hasFailure ? inside : [];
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

  /** A line without a timestamp continues the line before it, so it takes that line's time. */
  private static parse(log: string): LogLine[] {
    const lines: LogLine[] = [];
    let time: number | null = null;

    for (const raw of log.replace(/^\uFEFF/u, '').split(/\r?\n/u)) {
      const match = timestampedLine.exec(raw);
      if (match?.groups?.['time'] !== undefined) {
        time = Date.parse(match.groups['time']);
      }
      lines.push({
        time,
        text: stripVTControlCharacters(match?.groups?.['text'] ?? raw),
      });
    }
    return lines;
  }

  private static second(timestamp: string | null): number {
    return timestamp === null
      ? NaN
      : Math.floor(Date.parse(timestamp) / 1000) * 1000;
  }

  private static inSecond(line: LogLine, start: number): boolean {
    return line.time !== null && line.time >= start && line.time < start + 1000;
  }

  private static within(
    props: StepTiming & { lines: readonly LogLine[] },
  ): LogLine[] {
    const start = GithubWholeJobLogExcerpt.second(props.step.startedAt);
    const end = GithubWholeJobLogExcerpt.second(props.step.completedAt) + 1000;
    const previousEnd = props.previousStep?.completedAt;
    const nextStart = props.nextStep?.startedAt;
    const from =
      previousEnd == null
        ? start
        : Math.max(start, GithubWholeJobLogExcerpt.second(previousEnd) + 1000);
    const until =
      nextStart == null
        ? end
        : Math.min(end, GithubWholeJobLogExcerpt.second(nextStart));
    return props.lines.filter(
      ({ time }) => time !== null && time >= from && time < until,
    );
  }

  private static withoutTrailingBlanks(lines: readonly LogLine[]): LogLine[] {
    const end = lines.findLastIndex(({ text }) => text.trim() !== '');
    return lines.slice(0, end + 1);
  }
}
