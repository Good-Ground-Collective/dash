/** A seeded source of randomness and the line-ending and whitespace styling the body generators share, so a failing case can be replayed. */
export class BodyGenerator {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  protected next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;

    return this.state / 0x100000000;
  }

  protected int(limit: number): number {
    return Math.floor(this.next() * limit);
  }

  protected pick(items: readonly string[]): string {
    return items[this.int(items.length)] ?? '';
  }

  protected shuffled(items: readonly string[]): string[] {
    const copy = [...items];

    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = this.int(index + 1);
      const held = copy[index] ?? '';

      copy[index] = copy[other] ?? '';
      copy[other] = held;
    }

    return copy;
  }

  protected styled(markdown: string): string {
    let styled = markdown;

    if (this.next() > 0.6) {
      const mixed = this.next() > 0.8;

      styled = styled.replace(/\n/g, () =>
        mixed && this.next() > 0.5 ? '\n' : '\r\n',
      );
    }

    if (this.next() > 0.7) {
      styled = styled.replace(/\r?\n/g, (match) =>
        this.next() > 0.7 ? `  \t${match}` : match,
      );
    }

    if (this.next() > 0.6) styled = styled.trimEnd();

    if (this.next() > 0.8) styled = `\n\n${styled}`;

    return styled;
  }
}
