import type { PushNotification } from '#src/push/contracts/push-notification.ts';

/** The JSON a browser's service worker reads. Browsers rely on exactly `{title, body, url[, image]}`, so the fields the iPhone app uses never reach them. */
export class WebPushPayload {
  static of(notification: PushNotification): string {
    const { title, body, url, image } = notification;
    if (image === undefined) {
      return JSON.stringify({ title, body, url });
    }
    return JSON.stringify({ title, body, url, image });
  }
}
