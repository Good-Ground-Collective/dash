import { z } from 'zod';

import type { TextDeltaCoalescer } from '#src/run/services/text-delta-coalescer/text-delta-coalescer.ts';

const intervalTextDeltaCoalescerPropsSchema = z.object({
  intervalMs: z
    .number()
    .int()
    .positive()
    .describe('The least time between two emits.'),
  emit: z
    .custom<(text: string) => void>()
    .describe('Receives the coalesced text.'),
});

export class IntervalTextDeltaCoalescer implements TextDeltaCoalescer {
  private readonly props: z.output<
    typeof intervalTextDeltaCoalescerPropsSchema
  >;
  private buffer = '';
  private timer: NodeJS.Timeout | null = null;

  constructor(props: z.input<typeof intervalTextDeltaCoalescerPropsSchema>) {
    this.props = intervalTextDeltaCoalescerPropsSchema.parse(props);
  }

  add(text: string): void {
    this.buffer += text;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      const text = this.buffer;
      this.buffer = '';
      this.props.emit(text);
    }, this.props.intervalMs);
  }

  discard(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.buffer = '';
  }
}
