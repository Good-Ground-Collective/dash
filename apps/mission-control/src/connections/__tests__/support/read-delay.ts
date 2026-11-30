/** Makes each provider read wait `delayMilliseconds`, and counts the most reads that were waiting at once. */
export class ReadDelay {
  delayMilliseconds = 0;
  mostConcurrent = 0;
  private waiting = 0;

  async wait(): Promise<void> {
    this.waiting += 1;
    this.mostConcurrent = Math.max(this.mostConcurrent, this.waiting);
    try {
      if (this.delayMilliseconds > 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, this.delayMilliseconds),
        );
      }
    } finally {
      this.waiting -= 1;
    }
  }

  reset(): void {
    this.delayMilliseconds = 0;
    this.mostConcurrent = 0;
  }
}
