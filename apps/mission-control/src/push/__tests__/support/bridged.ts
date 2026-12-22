import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { LiveNeedsYouPushBridge } from '#src/push/services/needs-you-push-bridge/needs-you-push-bridge.ts';
import type { PushDeliveryWorkflows } from '#src/push/services/push-delivery-workflows/push-delivery-workflows.ts';

/** The bridge over a live event stream and a workflow queue that only records what it is asked to queue. */
export class RecordedDeliveries implements Pick<
  PushDeliveryWorkflows,
  'deliver' | 'clear'
> {
  readonly clears: { userId: string; collapseIds: string[]; key: string }[] =
    [];

  readonly requests: {
    userId: string;
    notification: PushNotification;
    itemId: string | null;
    questionId?: string;
  }[] = [];

  async clear(props: {
    userId: string;
    collapseIds: string[];
    key: string;
  }): Promise<void> {
    this.clears.push(props);
  }

  async deliver(props: {
    userId: string;
    notification: PushNotification;
    itemId: string | null;
    questionId?: string;
  }): Promise<void> {
    this.requests.push(props);
  }
}

export class Bridged {
  readonly liveEvents = new InProcessLiveEvents();
  readonly deliveries = new RecordedDeliveries();

  readonly bridge = new LiveNeedsYouPushBridge({
    liveEvents: this.liveEvents,
    workflows: this.deliveries,
    webOrigin: 'https://dash.example.com',
  });

  constructor(props: { released?: boolean } = {}) {
    this.bridge.start();
    if (props.released !== false) {
      this.bridge.release();
    }
  }
}
