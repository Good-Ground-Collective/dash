/** What the header's Sync now says. */
export class ObjectiveSyncWording {
  static readonly BUTTON = 'Sync now';
  static readonly BUSY = 'Syncing…';
  /** Announced once when a press is refused for the cooldown, in place of its countdown. */
  static readonly COOLING = 'Sync is cooling down';
  static readonly REFUSED = 'Mission Control didn’t take that. Try again.';

  static tryAgain(seconds: number): string {
    return `Try again in ${String(seconds)} s`;
  }
}
