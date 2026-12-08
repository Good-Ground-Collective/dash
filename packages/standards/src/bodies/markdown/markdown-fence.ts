/** Tracks fenced code blocks line by line, so a heading or tag inside a fence is never read as structure. */
export class MarkdownFence {
  private marker: string | undefined;

  /** Whether the lines fed so far leave a fence unclosed. */
  get open(): boolean {
    return this.marker !== undefined;
  }

  /** Feeds the next line, without its ending. Returns whether the line is part of a fence, counting the opening and closing fence lines. */
  consume(content: string): boolean {
    if (this.marker === undefined) {
      const opening = /^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(content);
      const marker = opening?.[1] ?? opening?.[2];

      if (marker === undefined) return false;

      this.marker = marker;
      return true;
    }

    const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(content)?.[1];

    if (
      closing !== undefined &&
      closing.startsWith(this.marker.charAt(0)) &&
      closing.length >= this.marker.length
    ) {
      this.marker = undefined;
    }

    return true;
  }
}
