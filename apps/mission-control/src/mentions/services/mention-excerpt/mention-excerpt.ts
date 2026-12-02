const maxCharacters = 240;

/** The start of a mention as a person is shown it. */
export class MentionExcerpt {
  /** What the author wrote, without the lines they quoted from earlier messages, on one line and cut to 240 characters with an ellipsis when it was longer. Falls back to the quoted text when nothing else was written. */
  static of(text: string): string {
    const written = text
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('>'))
      .join(' ');
    const collapsed = MentionExcerpt.collapsed(written);
    const line = collapsed === '' ? MentionExcerpt.collapsed(text) : collapsed;
    const characters = Array.from(line);
    if (characters.length <= maxCharacters) {
      return line === '' ? '(no text)' : line;
    }
    return `${characters
      .slice(0, maxCharacters - 1)
      .join('')
      .trimEnd()}…`;
  }

  private static collapsed(text: string): string {
    return text.replaceAll(/\s+/gu, ' ').trim();
  }
}
