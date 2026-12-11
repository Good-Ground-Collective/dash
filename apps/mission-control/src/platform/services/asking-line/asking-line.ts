/** The line of an agent's Markdown question that asks, as plain text, for places with room for one line. The detail an agent puts under it is left out. */
export class AskingLine {
  static of(question: string): string {
    const line = question.trim().split('\n', 1)[0] ?? '';

    return line
      .replace(/^(?:[-*+]|\d{1,3}[.)])\s+/u, '')
      .replaceAll(/\*\*(\S(?:.*?\S)?)\*\*/gu, '$1')
      .replaceAll(/`([^`]+)`/gu, '$1')
      .replaceAll(/\[([^\]]+)\]\([^)\s]+\)/gu, '$1')
      .trim();
  }
}
