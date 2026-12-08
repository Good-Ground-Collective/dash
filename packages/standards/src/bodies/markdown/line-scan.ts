import {
  noScanProbe,
  type ScanProbe,
} from '#src/bodies/markdown/scan-probe.js';

/** A run of three or more backticks or tildes after up to three spaces of indent. */
export type DelimiterRun = {
  indent: number;
  char: string;
  length: number;
  /** The index just past the run. */
  end: number;
};

/** Reads a line one character at a time and reports every character it examines to the probe, so the work done inside a line is counted rather than hidden in a regular expression. */
export class LineScan {
  constructor(private readonly probe: ScanProbe = noScanProbe) {}

  /** Reports characters read by work that is not done through this class, such as a split or a join. */
  visit(characters: number): void {
    this.probe.visit(characters);
  }

  at(text: string, index: number): string {
    this.probe.visit(1);

    return text.charAt(index);
  }

  /** How many spaces start the text, up to `max`. */
  spaces(text: string, max: number): number {
    let count = 0;

    while (count < max && this.at(text, count) === ' ') count += 1;

    return count;
  }

  run(text: string, from: number, char: string): number {
    let length = 0;

    while (this.at(text, from + length) === char) length += 1;

    return length;
  }

  delimiter(text: string): DelimiterRun | undefined {
    const indent = this.spaces(text, 3);
    const char = this.at(text, indent);

    if (char !== '`' && char !== '~') return undefined;

    const length = this.run(text, indent, char);

    return length < 3
      ? undefined
      : { indent, char, length, end: indent + length };
  }

  /** The index of the first character from `from` that is not a space or a tab. */
  skipBlank(text: string, from: number): number {
    let index = from;

    while (this.isBlankChar(this.at(text, index))) index += 1;

    return index;
  }

  /** Whether everything from `from` is a space or a tab. */
  onlyBlank(text: string, from: number): boolean {
    return this.skipBlank(text, from) >= text.length;
  }

  /** Whether `char` does not occur from `from` on. */
  lacks(text: string, from: number, char: string): boolean {
    for (let index = from; index < text.length; index += 1) {
      if (this.at(text, index) === char) return false;
    }

    return true;
  }

  /** Whether no line terminator occurs from `from` on, which is what a regular expression's `.*` requires. */
  isPlainLine(text: string, from: number): boolean {
    for (let index = from; index < text.length; index += 1) {
      const char = this.at(text, index);

      if (char === '\r' || char === '\n') return false;
      if (char === ' ' || char === ' ') return false;
    }

    return true;
  }

  /** The index of the first character that is not whitespace. */
  skipWhitespace(text: string): number {
    let index = 0;

    while (index < text.length && /\s/.test(this.at(text, index))) index += 1;

    return index;
  }

  literalAt(
    text: string,
    index: number,
    literal: string,
    foldCase = false,
  ): boolean {
    for (let offset = 0; offset < literal.length; offset += 1) {
      const char = this.at(text, index + offset);
      const seen = foldCase ? char.toLowerCase() : char;

      if (seen !== literal.charAt(offset)) return false;
    }

    return true;
  }

  /** The index of the first occurrence of `literal` at or after `from`, or -1. */
  indexOf(text: string, literal: string, from = 0, foldCase = false): number {
    for (let index = from; index + literal.length <= text.length; index += 1) {
      if (this.literalAt(text, index, literal, foldCase)) return index;
    }

    return -1;
  }

  /** How many times `literal` occurs, not overlapping. With `wordEnd`, the character after it must not continue a word. */
  count(text: string, literal: string, wordEnd = false): number {
    let found = 0;
    let index = 0;

    while (index + literal.length <= text.length) {
      const end = index + literal.length;

      if (
        this.literalAt(text, index, literal) &&
        !(wordEnd && /\w/.test(this.at(text, end)))
      ) {
        found += 1;
        index = end;
      } else {
        index += 1;
      }
    }

    return found;
  }

  private isBlankChar(char: string): boolean {
    return char === ' ' || char === '\t';
  }
}
