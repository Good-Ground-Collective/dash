/** Runs work one at a time per key, as Postgres advisory locks do, taking several keys in key order. */
export class InMemoryKeyLocks {
  private readonly tails = new Map<string, Promise<void>>();

  /** Runs `work` once every key is free and holds them until it ends. */
  async holding<T>(
    keys: readonly string[],
    work: () => Promise<T>,
  ): Promise<T> {
    const releases: (() => void)[] = [];
    try {
      for (const key of keys.toSorted()) {
        releases.push(await this.acquire(key));
      }
      return await work();
    } finally {
      for (const release of releases) {
        release();
      }
    }
  }

  private async acquire(key: string): Promise<() => void> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release = (): void => undefined;
    const tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(
      key,
      previous.then(() => tail),
    );
    await previous;
    return release;
  }
}
