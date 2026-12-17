/** The runs of a script that a test started, so cleanup can wait for them, and a run nobody awaits leaks no unhandled rejection. */
export class RunTracker {
  private readonly running = new Set<Promise<undefined>>();

  /** Follows `run` until it settles, whichever way it ends, and returns `run` itself. */
  track<T>(run: Promise<T>): Promise<T> {
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    this.running.add(settled);
    void settled.then(() => this.running.delete(settled));
    return run;
  }

  /** Waits until every run followed so far has settled. */
  async settled(): Promise<void> {
    await Promise.all(this.running);
  }
}
