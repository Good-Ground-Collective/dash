/** A run of three or more backticks or tildes after up to three spaces of indent. */
export type DelimiterRun = {
  indent: number;
  char: string;
  length: number;
  /** The index just past the run. */
  end: number;
};

/** Reads a line one character at a time, so the work done inside a line is linear and is not hidden in a backtracking regular expression. */
export class LineScan {
  at(text: string, index: number): string {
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

  /** Whether the text from `from` to the end holds no line terminator, matching what a regular expression's `.*` would accept; this treats U+2028 and U+2029 as terminators too. */
  isPlainLine(text: string, from: number): boolean {
    for (let index = from; index < text.length; index += 1) {
      const char = this.at(text, index);

      if (char === '\r' || char === '\n') return false;
      if (char === '\u2028' || char === '\u2029') return false;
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

  /** Whether a `<details` opening tag starts at `index`: any letter case, then the end of the text, `>` or whitespace. `<details/>` and `<details-x>` are not opening tags. */
  opensDetails(text: string, index: number): boolean {
    if (!this.literalAt(text, index, '<details', true)) return false;

    const after = this.at(text, index + '<details'.length);

    return after === '' || after === '>' || /\s/.test(after);
  }

  /** Whether a `</details>` closing tag starts at `index`, in any letter case. */
  closesDetails(text: string, index: number): boolean {
    return this.literalAt(text, index, '</details>', true);
  }

  /** The index of the last `</details>` closing tag, in any letter case, or -1. */
  lastClosingDetails(text: string): number {
    for (let index = text.length - 1; index >= 0; index -= 1) {
      if (this.closesDetails(text, index)) return index;
    }

    return -1;
  }

  /** For each backtick run in the line from `from` that opens a code span, the index just past the run that closes it, keyed by the opening run's start. A backslash escapes a backtick outside a code span, so after an odd number of backslashes the run's first backtick is literal and the rest of the run opens; inside a span a backslash escapes nothing, so a closer is the next run of exactly the opener's length. An opener with no such closer is literal. Each run is visited once, so the work is linear. */
  codeSpans(content: string, from: number): Map<number, number> {
    const runs: { start: number; length: number; opens: number }[] = [];
    const byLength = new Map<number, number[]>();
    let index = from;

    while (index < content.length) {
      if (this.at(content, index) !== '`') {
        index += 1;
        continue;
      }

      const length = this.run(content, index, '`');
      const escaped = this.backslashesBefore(content, index, from) % 2 === 1;
      const positions = byLength.get(length) ?? [];

      positions.push(runs.length);
      byLength.set(length, positions);
      runs.push({
        start: index,
        length,
        opens: escaped ? length - 1 : length,
      });
      index += length;
    }

    const spans = new Map<number, number>();
    const cursors = new Map<number, number>();
    let position = 0;

    while (position < runs.length) {
      const { start, opens } = runs[position] ?? { start: 0, opens: 0 };
      const closer = this.closerAfter(byLength, cursors, position, opens);

      if (closer === -1) {
        position += 1;
        continue;
      }

      const { start: closeStart, length } = runs[closer] ?? {
        start: 0,
        length: 0,
      };

      spans.set(start, closeStart + length);
      position = closer + 1;
    }

    return spans;
  }

  /** The position of the next run after `position` whose raw length is `length`, or -1. The cursor for each length only moves forward, because `position` only does. */
  private closerAfter(
    byLength: ReadonlyMap<number, number[]>,
    cursors: Map<number, number>,
    position: number,
    length: number,
  ): number {
    const positions = byLength.get(length);

    if (length < 1 || positions === undefined) return -1;

    let cursor = cursors.get(length) ?? 0;

    while (cursor < positions.length && (positions[cursor] ?? 0) <= position) {
      cursor += 1;
    }

    cursors.set(length, cursor);

    return positions[cursor] ?? -1;
  }

  /** How many backslashes sit directly before `index`, not looking before `from`. */
  private backslashesBefore(
    content: string,
    index: number,
    from: number,
  ): number {
    let count = 0;

    while (
      index - count > from &&
      this.at(content, index - count - 1) === '\\'
    ) {
      count += 1;
    }

    return count;
  }

  private isBlankChar(char: string): boolean {
    return char === ' ' || char === '\t';
  }
}
