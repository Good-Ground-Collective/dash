import { Buffer } from 'node:buffer';
import { stripVTControlCharacters } from 'node:util';

const timestampedLine = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z ?/u;

export const logTailLines = 40;
const maxLineLength = 600;
const maxTailBytes = 12_000;

/** Sanitizes and bounds the output returned for one GitHub Actions step. */
export class GithubJobLogExcerpt {
  static tail(props: { log: string }): string[] | null {
    const lines = props.log
      .replace(/^\uFEFF/u, '')
      .split(/\r?\n/u)
      .map((line) =>
        stripVTControlCharacters(line.replace(timestampedLine, '')),
      );
    const end = lines.findLastIndex((line) => line.trim() !== '');
    const tail = GithubJobLogExcerpt.capped(
      lines.slice(0, end + 1).slice(-logTailLines),
    );
    return tail.length === 0 ? null : tail;
  }

  private static capped(lines: readonly string[]): string[] {
    const shortened = lines.map((line) =>
      line.length > maxLineLength ? line.slice(0, maxLineLength) + '…' : line,
    );

    let length = 0;
    const kept: string[] = [];
    for (const line of shortened.toReversed()) {
      length += Buffer.byteLength(line) + 1;
      if (length > maxTailBytes) {
        break;
      }
      kept.unshift(line);
    }
    return kept;
  }
}
