/** Line-level facts about markdown text that must be read without altering a byte of it. */
export class MarkdownLines {
  /** Splits on `\n` and keeps each line's own ending, so joining the result gives the input back. */
  static split(markdown: string): string[] {
    return markdown.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  }

  static content(line: string): string {
    return line.replace(/\r?\n$/, '');
  }

  static endingOf(line: string): string {
    return line.slice(MarkdownLines.content(line).length);
  }

  static isBlank(line: string): boolean {
    return MarkdownLines.content(line).trim() === '';
  }

  /** `\r\n` when the text uses it anywhere, otherwise `\n`. */
  static dominantEnding(markdown: string): string {
    return markdown.includes('\r\n') ? '\r\n' : '\n';
  }

  /** The whitespace that closes the text: the last line's ending plus any blank lines after it. */
  static trailingWhitespace(markdown: string): string {
    return markdown.slice(markdown.trimEnd().length);
  }

  static withEnding(markdown: string, ending: string): string {
    return markdown.replace(/\r?\n/g, ending);
  }
}
