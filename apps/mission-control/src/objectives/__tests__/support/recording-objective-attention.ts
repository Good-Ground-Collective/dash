import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';

/** Remembers each request to raise or clear attention, in order. */
export class RecordingObjectiveAttention implements ObjectiveAttention {
  readonly raised: { userId: string; nodeId: string; title: string | null }[] =
    [];
  readonly cleared: { userId: string; nodeId: string }[] = [];

  async raise(props: {
    userId: string;
    nodeId: string;
    title: string | null;
  }): Promise<void> {
    this.raised.push(props);
  }

  async clear(props: { userId: string; nodeId: string }): Promise<void> {
    this.cleared.push(props);
  }
}
