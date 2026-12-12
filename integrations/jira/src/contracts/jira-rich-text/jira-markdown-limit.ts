/** Cuts converted Markdown to a length without leaving a delimiter, link or surrogate pair open. */
export class JiraMarkdownLimit {
  /** Joins the blocks with blank lines and stops at the last whole block, then the last whole line, that fits. A single line too long for what remains is cut by code point and its open markup dropped. */
  static cut(props: { blocks: readonly string[]; limit: number }): string {
    let text = '';
    for (const block of props.blocks) {
      const separator = text === '' ? '' : '\n\n';
      const room = props.limit - text.length - separator.length;
      if (block.length <= room) {
        text += separator + block;
        continue;
      }
      const piece = JiraMarkdownLimit.fit({ block, room });
      return piece === '' ? text : text + separator + piece;
    }
    return text;
  }

  private static fit(props: { block: string; room: number }): string {
    if (props.room <= 0) {
      return '';
    }
    const [first = '', ...rest] = props.block.split('\n');
    let kept = '';
    for (const line of [first, ...rest]) {
      const next = kept === '' ? line : `${kept}\n${line}`;
      if (next.length > props.room) {
        break;
      }
      kept = next;
    }
    if (kept !== '') {
      return kept;
    }
    return JiraMarkdownLimit.withoutOpenMarkup(
      JiraMarkdownLimit.byCodePoint({ text: first, room: props.room }),
    ).trimEnd();
  }

  private static byCodePoint(props: { text: string; room: number }): string {
    let cut = '';
    for (const point of props.text) {
      if (cut.length + point.length > props.room) {
        break;
      }
      cut += point;
    }
    return cut;
  }

  private static withoutOpenMarkup(text: string): string {
    const openAt = JiraMarkdownLimit.openMarkupAt(text);
    return openAt === -1
      ? text
      : JiraMarkdownLimit.withoutOpenMarkup(text.slice(0, openAt));
  }

  private static openMarkupAt(text: string): number {
    const single = text.replaceAll('**', '  ');
    const candidates = [
      JiraMarkdownLimit.lastOddAt({ text, mark: '`' }),
      JiraMarkdownLimit.lastOddAt({ text, mark: '**' }),
      JiraMarkdownLimit.lastOddAt({ text: single, mark: '*' }),
      text.lastIndexOf('[') > text.lastIndexOf(')')
        ? text.lastIndexOf('[')
        : -1,
    ];
    return Math.max(...candidates);
  }

  private static lastOddAt(props: { text: string; mark: string }): number {
    const count = props.text.split(props.mark).length - 1;
    return count % 2 === 1 ? props.text.lastIndexOf(props.mark) : -1;
  }
}
