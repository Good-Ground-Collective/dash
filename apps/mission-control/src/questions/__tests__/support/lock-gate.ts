const blockedAfterMilliseconds = 300;

/** A latch a test holds a transaction open on, and the check that another transaction is waiting on a lock. */
export class LockGate {
  private readonly latch = Promise.withResolvers<void>();

  get opened(): Promise<void> {
    return this.latch.promise;
  }

  open(): void {
    this.latch.resolve();
  }

  /** Whether `work` is still waiting after a moment, which is how a lock wait shows. */
  static async stillWaiting(work: Promise<unknown>): Promise<boolean> {
    const waited = Symbol('waited');
    const first = await Promise.race([
      work,
      new Promise<symbol>((resolve) =>
        setTimeout(() => resolve(waited), blockedAfterMilliseconds),
      ),
    ]);
    return first === waited;
  }
}
