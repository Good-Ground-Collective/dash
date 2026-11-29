import { stripVTControlCharacters } from 'node:util';

import type { GithubJobStep } from '#src/contracts/github-job-response.ts';

const timestampedLine =
  /^(?<time>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) ?(?<text>.*)$/u;

export interface LogLine {
  time: number | null;
  text: string;
}

export type StepTimes = {
  step: Pick<GithubJobStep, 'startedAt' | 'completedAt'>;
  previousStep?: Pick<GithubJobStep, 'completedAt'> | undefined;
  nextStep?: Pick<GithubJobStep, 'startedAt'> | undefined;
};

/** The lines of a job's log with the times GitHub stamped them with, and the seconds a step's recorded times allow them in. */
export class GithubJobLogLines {
  /** A line without a timestamp continues the line before it, so it takes that line's time. */
  static parse(log: string): LogLine[] {
    const lines: LogLine[] = [];
    let time: number | null = null;

    for (const raw of log.replace(/^﻿/u, '').split(/\r?\n/u)) {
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

  static second(timestamp: string | null): number {
    return timestamp === null
      ? NaN
      : Math.floor(Date.parse(timestamp) / 1000) * 1000;
  }

  static inSecond(line: LogLine, start: number): boolean {
    return line.time !== null && line.time >= start && line.time < start + 1000;
  }

  static within(props: StepTimes & { lines: readonly LogLine[] }): LogLine[] {
    const start = GithubJobLogLines.second(props.step.startedAt);
    const end = GithubJobLogLines.second(props.step.completedAt) + 1000;
    const previousEnd = props.previousStep?.completedAt;
    const nextStart = props.nextStep?.startedAt;
    const from =
      previousEnd == null
        ? start
        : Math.max(start, GithubJobLogLines.second(previousEnd) + 1000);
    const until =
      nextStart == null
        ? end
        : Math.min(end, GithubJobLogLines.second(nextStart));
    return props.lines.filter(
      ({ time }) => time !== null && time >= from && time < until,
    );
  }

  static withoutTrailingBlanks(lines: readonly LogLine[]): LogLine[] {
    const end = lines.findLastIndex(({ text }) => text.trim() !== '');
    return lines.slice(0, end + 1);
  }
}
