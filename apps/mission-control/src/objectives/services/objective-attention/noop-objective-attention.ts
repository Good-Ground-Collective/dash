import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';

/** Asks no one anything, for a deployment that has nowhere to show the request. */
export class NoopObjectiveAttention implements ObjectiveAttention {
  async raise(): Promise<void> {}

  async clear(): Promise<void> {}
}
