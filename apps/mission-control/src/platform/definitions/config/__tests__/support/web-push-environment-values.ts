import { generateVAPIDKeys } from 'web-push';

const vapidKeys = generateVAPIDKeys();

/** A VAPID key pair generated for this test run, never a real one, with the contact production uses. */
export class WebPushEnvironmentValues {
  static readonly PUBLIC_KEY = vapidKeys.publicKey;
  static readonly PRIVATE_KEY = vapidKeys.privateKey;

  /** The three web push variables a production environment sets. */
  static environment() {
    return {
      WEB_PUSH_VAPID_PUBLIC_KEY: vapidKeys.publicKey,
      WEB_PUSH_VAPID_PRIVATE_KEY: vapidKeys.privateKey,
      WEB_PUSH_SUBJECT: 'https://dash.doublel.studio',
    };
  }
}
