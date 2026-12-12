/** Wraps text in an inline Markdown code span that survives backticks in the text. */
export class JiraCodeSpan {
  /** Fences with one more backtick than the longest run in the text, padding with a space when the text starts or ends with a backtick. */
  static of(text: string): string {
    const longestRun = Math.max(
      0,
      ...(text.match(/`+/gu) ?? []).map((run) => run.length),
    );
    const fence = '`'.repeat(longestRun + 1);
    const padding = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
    return `${fence}${padding}${text}${padding}${fence}`;
  }
}
