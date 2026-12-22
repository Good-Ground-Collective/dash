import { Notification, type NotificationOptions } from 'apns2';

import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { apnsPayloadByteLimit } from '#src/push/definitions/push-limits/push-limits.ts';

/** Stands in for the device token, which apns2 requires but which is not part of the payload. */
const deviceTokenPlaceholder = 'device-token';

/** The keys that sit beside `aps` in the payload. */
type ApnsCustomKeys = {
  url: string;
  itemId?: string;
  questionId?: string;
  kind?: string;
  answer?: NonNullable<PushNotification['answer']>;
  image?: string;
};

/** The APNs payload for a notification: the options that map it onto APNs, and the trimming that keeps it within Apple's size limit. */
export class ApnsPayload {
  /** The alert, category, thread and custom keys for a notification. `mutable-content` is set when there is an image or answer buttons, because the app's notification extension only runs then. */
  static optionsOf(notification: PushNotification): NotificationOptions {
    const { image, answer, category, threadId } = notification;
    const options: NotificationOptions = {
      alert: { title: notification.title, body: notification.body },
      mutableContent: image !== undefined || answer !== undefined,
    };
    if (category !== undefined) {
      options.category = category;
    }
    if (threadId !== undefined) {
      options.threadId = threadId;
    }

    const data: ApnsCustomKeys = { url: notification.url };
    if (notification.itemId !== undefined) {
      data.itemId = notification.itemId;
    }
    if (notification.questionId !== undefined) {
      data.questionId = notification.questionId;
    }
    if (notification.kind !== undefined) {
      data.kind = notification.kind;
    }
    if (answer !== undefined) {
      data.answer = answer;
    }
    if (image !== undefined) {
      data.image = image;
    }
    options.data = data;
    return options;
  }

  /** The notification with the image, then the answer, then the thread dropped, in that order, until its payload fits. The item, question and link are never dropped. Dropping the answer from a QUESTION_SINGLE_SELECT notification also changes its category to NEEDS_YOU, because that category has no options to show without the answer. A PERMISSION_ASK category is never changed. */
  static fit(notification: PushNotification): PushNotification {
    let fitted = notification;
    for (const droppable of ['image', 'answer', 'threadId'] as const) {
      if (ApnsPayload.bytesOf(fitted) <= apnsPayloadByteLimit) {
        break;
      }
      const { [droppable]: dropped, ...rest } = fitted;
      fitted = rest;
      if (
        droppable === 'answer' &&
        dropped !== undefined &&
        fitted.category === 'QUESTION_SINGLE_SELECT'
      ) {
        fitted = { ...fitted, category: 'NEEDS_YOU' };
      }
    }
    return fitted;
  }

  /** The size of the payload apns2 builds for the notification, which is what is sent to Apple. */
  private static bytesOf(notification: PushNotification): number {
    const built = new Notification(
      deviceTokenPlaceholder,
      ApnsPayload.optionsOf(notification),
    ).buildApnsOptions();
    return Buffer.byteLength(JSON.stringify(built), 'utf8');
  }
}
