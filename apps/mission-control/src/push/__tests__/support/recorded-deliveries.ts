import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import type { PushDeliveryWorkflows } from '#src/push/services/push-delivery-workflows/push-delivery-workflows.ts';

/** A workflow queue that records each push and clear it is asked to queue instead of starting a workflow. */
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
