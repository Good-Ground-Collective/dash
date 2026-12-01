import type { HarnessPublication } from '#src/benches/definitions/bench-harness-releases/bench-harness-releases.ts';

export interface HarnessReleaseLookup {
  /** The latest release number, or `null` when the publisher does not answer or names no version. */
  latest(publication: HarnessPublication): Promise<string | null>;
}
