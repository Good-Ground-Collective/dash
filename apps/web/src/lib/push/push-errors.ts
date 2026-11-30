/** The person declined, or the browser already blocks, notifications from Dash. */
export class PushPermissionDeniedError extends Error {
  override name = 'PushPermissionDeniedError';

  constructor() {
    super('Notifications from Dash are blocked in this browser');
  }
}

/** The browser has no way to receive push, or no service worker to receive it with. */
export class PushUnsupportedError extends Error {
  override name = 'PushUnsupportedError';

  constructor() {
    super('This browser cannot receive push notifications');
  }
}
