import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { PushOptInStatus } from '#lib/push/push-opt-in.ts';
import {
  PushPermissionDeniedError,
  PushUnsupportedError,
} from '#lib/push/push-errors.ts';

/** What the Notifications section says to the person. */
export class PushWording {
  /** Why this browser can't be switched on, or `null` when it can. */
  static unavailable(status: PushOptInStatus): string | null {
    if (status === 'needs-home-screen') {
      return 'To get notifications on an iPhone or iPad, add Dash to your Home Screen first: tap Share, then Add to Home Screen. Then open Dash from there and come back to this page.';
    }
    if (status === 'unsupported') {
      return 'This browser can’t receive push notifications. Try Dash in a recent Chrome, Firefox, Edge or Safari.';
    }
    if (status === 'blocked') {
      return 'Notifications from Dash are blocked in this browser. Allow them in the browser’s site settings, then reload this page.';
    }
    return null;
  }

  /** What went wrong, in terms of what the person was doing. */
  static explain(cause: unknown): string {
    if (cause instanceof PushPermissionDeniedError) {
      return 'Dash needs your permission to show notifications. You can allow it in the browser’s site settings.';
    }
    if (cause instanceof PushUnsupportedError) {
      return 'This browser can’t receive push notifications. Try Dash in a recent Chrome, Firefox, Edge or Safari.';
    }
    if (cause instanceof MissionControlError && cause.status === 409) {
      return 'Notifications aren’t set up on this Dash yet. Ask whoever runs it to turn them on.';
    }
    if (cause instanceof MissionControlError && cause.status === 401) {
      return 'Your session has ended. Sign in again, then try once more.';
    }
    return 'Dash couldn’t change notifications for this browser. Try again.';
  }
}
