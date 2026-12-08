import type { ScanProbe } from '#src/bodies/markdown/scan-probe.js';

/** Counts the scan steps and the characters a scanner reads, so a linear-time claim is a deterministic count. */
export class CountingProbe implements ScanProbe {
  steps = 0;
  characters = 0;

  visit(characters: number): void {
    this.steps += 1;
    this.characters += characters;
  }

  /** Whether four times the input cost at most about four times the work plus a small constant. */
  static isLinear(small: CountingProbe, large: CountingProbe): boolean {
    return (
      large.characters <= small.characters * 4 + 64 &&
      large.steps <= small.steps * 4 + 8
    );
  }
}
