/** What the header's Sync now says. */
export class ObjectiveSyncWording {
  static readonly BUTTON = 'Sync now';
  static readonly BUSY = 'Syncing…';
  static readonly REFUSED = 'Mission Control didn’t take that. Try again.';

  static tryAgain(seconds: number): string {
    return `Try again in ${String(seconds)} s`;
  }
}
