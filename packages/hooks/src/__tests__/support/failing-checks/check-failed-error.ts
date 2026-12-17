/** What the failing checks fail with, so a test can tell it from a fault of its own. */
export class CheckFailedError extends Error {
  override name = 'CheckFailedError';
}
