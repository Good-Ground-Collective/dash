import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';

/** Remembers each request to raise or clear attention, in order. */
export class RecordingObjectiveAttention implements ObjectiveAttention {
  readonly raised: { userId: string; nodeId: string; title: string | null }[] =
    [];
  readonly cleared: { userId: string; nodeId: string }[] = [];
  /** Rejects the next raise with this error, once. */
  failNext: Error | null = null;
  /** Rejects the next clear with this error, once. */
  failNextClear: Error | null = null;

  async raise(props: {
    userId: string;
    nodeId: string;
    title: string | null;
  }): Promise<void> {
    if (this.failNext !== null) {
      const failure = this.failNext;
      this.failNext = null;
      throw failure;
    }
    this.raised.push(props);
  }

  async clear(props: { userId: string; nodeId: string }): Promise<void> {
    if (this.failNextClear !== null) {
      const failure = this.failNextClear;
      this.failNextClear = null;
      throw failure;
    }
    this.cleared.push(props);
  }
}
