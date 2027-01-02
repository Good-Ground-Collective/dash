/** Responses held back until a test answers them, in the order they were asked for. */
export class DeferredAnswers {
  private readonly waiting: ((response: Response) => void)[] = [];

  get asked(): number {
    return this.waiting.length;
  }

  async next(): Promise<Response> {
    return new Promise((resolve) => {
      this.waiting.push(resolve);
    });
  }

  answer(index: number, response: Response): void {
    this.waiting[index]?.(response);
  }
}
