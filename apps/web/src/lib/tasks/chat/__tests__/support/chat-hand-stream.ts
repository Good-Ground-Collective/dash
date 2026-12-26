import type {
  LiveEventStream,
  LiveOpen,
  LiveSubscription,
} from '#lib/live/live-event-stream.ts';

/** What a chat event carries: the chat it is for, and what happened in it. */
export interface ChatEventPayload {
  taskId: string;
  threadId: string;
  text?: string;
  seq?: number;
  seqs?: number[];
}

/** A stream the test opens and publishes on by hand, routing each event by its name. */
export class ChatHandStream implements LiveEventStream {
  private readonly opens: ((opened: LiveOpen) => void)[] = [];
  private readonly handlers = new Map<
    string,
    ((payload: ChatEventPayload) => void)[]
  >();

  subscribe<T>(subscription: LiveSubscription<T>): () => void {
    if (subscription.onOpen !== undefined) this.opens.push(subscription.onOpen);
    const { name, schema } = subscription.definition;
    const handler = (payload: ChatEventPayload): void =>
      subscription.onEvent(schema.parse(payload));
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]);
    return () => undefined;
  }

  open(reconnected: boolean): void {
    for (const opened of this.opens) opened({ reconnected });
  }

  publish(name: string, payload: ChatEventPayload): void {
    for (const handler of this.handlers.get(name) ?? []) handler(payload);
  }
}
