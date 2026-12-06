import type { ServiceAccountKind } from '#src/auth/contracts/service-account.ts';

const daySeconds = 60 * 60 * 24;

/** How long each kind's keys live. Bench and service keys never expire, so infrastructure isn't cut off by a forgotten rotation. Agent keys run away from a bench, such as in CI, so they expire and get rotated. */
export const keyLifetimeSeconds = {
  bench: null,
  service: null,
  agent: 90 * daySeconds,
} as const satisfies Record<ServiceAccountKind, number | null>;
