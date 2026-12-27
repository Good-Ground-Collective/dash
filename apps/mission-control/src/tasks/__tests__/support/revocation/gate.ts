/** A point a call under test stops at until the test lets it on. */
export class Gate {
  private readonly arrived = Promise.withResolvers<void>();
  private readonly released = Promise.withResolvers<void>();

  /** Resolves once a call is stopped at the gate. */
  get reached(): Promise<void> {
    return this.arrived.promise;
  }

  /** Called by the code under test. */
  async pass(): Promise<void> {
    this.arrived.resolve();
    await this.released.promise;
  }

  open(): void {
    this.released.resolve();
  }
}
