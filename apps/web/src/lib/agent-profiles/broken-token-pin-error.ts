/** A broken token can't run an agent, so it can't be the one an agent is pinned to. */
export class BrokenTokenPinError extends Error {
  override name = 'BrokenTokenPinError';
}
