import type {
  LiveEventStream,
  LiveOpen,
  LiveSubscription,
} from '#lib/live/live-event-stream.ts';

/** A stream the test opens and publishes on by hand. */
export class HandStream implements LiveEventStream {
  private readonly opens: ((opened: LiveOpen) => void)[] = [];
  /** Each subscriber, told which artifact's comments changed. */
  private readonly events: ((changedId: string) => void)[] = [];

  subscribe<T>(subscription: LiveSubscription<T>): () => void {
    if (subscription.onOpen !== undefined) this.opens.push(subscription.onOpen);
    this.events.push((changedId) =>
      subscription.onEvent(
        subscription.definition.schema.parse({ artifactId: changedId }),
      ),
    );
    return () => undefined;
  }

  open(reconnected: boolean): void {
    for (const opened of this.opens) opened({ reconnected });
  }

  changed(changedId: string): void {
    for (const event of this.events) event(changedId);
  }
}
