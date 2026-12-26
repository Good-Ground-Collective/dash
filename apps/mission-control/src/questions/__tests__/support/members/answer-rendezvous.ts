/** Holds each answer that arrives until a second one has, so both find the question open before either stores. */
export class AnswerRendezvous {
  /** While `false`, nobody is held. */
  holding = false;
  private waiting: (() => void)[] = [];

  async arrive(): Promise<void> {
    if (!this.holding) {
      return;
    }

    const { promise, resolve } = Promise.withResolvers<void>();
    this.waiting.push(resolve);
    if (this.waiting.length === 2) {
      this.waiting.forEach((release) => release());
      this.waiting = [];
    }
    await promise;
  }
}
