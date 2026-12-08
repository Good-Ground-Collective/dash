import { LineScan } from '#src/bodies/markdown/line-scan.js';
import {
  noScanProbe,
  type ScanProbe,
} from '#src/bodies/markdown/scan-probe.js';

/** Tracks fenced code blocks line by line, so a heading or tag inside a fence is never read as structure. */
export class MarkdownFence {
  private marker: string | undefined;
  private readonly scan: LineScan;

  constructor(probe: ScanProbe = noScanProbe) {
    this.scan = new LineScan(probe);
  }

  /** Whether the lines fed so far leave a fence unclosed. */
  get open(): boolean {
    return this.marker !== undefined;
  }

  /** Feeds the next line, without its ending. Returns whether the line is part of a fence, counting the opening and closing fence lines. */
  consume(content: string): boolean {
    const run = this.scan.delimiter(content);

    if (this.marker === undefined) {
      if (run === undefined) return false;

      const opens =
        run.char === '`'
          ? this.scan.lacks(content, run.end, '`')
          : this.scan.isPlainLine(content, run.end);

      if (!opens) return false;

      this.marker = content.slice(run.indent, run.end);
      return true;
    }

    if (
      run !== undefined &&
      run.char === this.marker.charAt(0) &&
      run.length >= this.marker.length &&
      this.scan.onlyBlank(content, run.end)
    ) {
      this.marker = undefined;
    }

    return true;
  }
}
