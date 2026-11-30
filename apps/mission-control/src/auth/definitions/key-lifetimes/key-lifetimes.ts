import type { ServiceAccountKind } from '#src/auth/contracts/service-account.ts';

const daySeconds = 60 * 60 * 24;

/** How long each kind's keys live. Bench keys never expire. Agent keys run away from a bench, such as in CI, so they expire and get rotated. */
export const keyLifetimeSeconds = {
  bench: null,
  agent: 90 * daySeconds,
} as const satisfies Record<ServiceAccountKind, number | null>;
