import { z } from 'zod';

import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { RecordedDeliveries } from '#src/push/__tests__/support/recorded-deliveries.ts';
import { LiveNeedsYouPushBridge } from '#src/push/services/needs-you-push-bridge/needs-you-push-bridge.ts';

const pushBridgeHarnessPropsSchema = z.object({
  released: z.boolean().default(true),
});

/** The bridge over a live event stream and a workflow queue that only records what it is asked to queue. */
export class PushBridgeHarness {
  readonly liveEvents = new InProcessLiveEvents();
  readonly deliveries = new RecordedDeliveries();

  readonly bridge = new LiveNeedsYouPushBridge({
    liveEvents: this.liveEvents,
    workflows: this.deliveries,
    webOrigin: 'https://dash.example.com',
  });

  constructor(input: z.input<typeof pushBridgeHarnessPropsSchema> = {}) {
    const props = pushBridgeHarnessPropsSchema.parse(input);
    this.bridge.start();
    if (props.released) {
      this.bridge.release();
    }
  }
}
