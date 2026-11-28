import { vi } from 'vitest';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
import { LiveNeedsYou } from '#lib/needs-you/live-needs-you.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';

export class Wire {
  static frame(item: NeedsYouItem): string {
    return JSON.stringify({
      ...item,
      openedAt: item.openedAt.toISOString(),
      resolvedAt: item.resolvedAt?.toISOString() ?? null,
    });
  }
}

class Reads {
  calls = 0;
  answers: NeedsYouItem[][] = [];

  listOpen = async (): Promise<NeedsYouItem[]> => {
    this.calls += 1;
    return this.answers.shift() ?? [];
  };
}

export class Following {
  static async flush(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  static of(props: { initial: NeedsYouItem[] }) {
    const reads = new Reads();
    const feed = new LiveNeedsYou({
      initial: props.initial,
      stream: new BrowserLiveEventStream({
        baseUrl: 'https://api.example.test',
      }),
      reads,
    });
    return { feed, reads };
  }
}
