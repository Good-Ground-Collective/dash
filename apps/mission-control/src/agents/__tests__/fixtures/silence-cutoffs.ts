import type { SilenceCutoffs } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';

/** A sweep at 10:00 on 2026-11-27 with the production thresholds: working is stale after 10 minutes and lost after 30, waiting after 30 minutes and 2 hours. */
export const silenceCutoffs = {
  working: {
    staleBefore: new Date('2026-11-27T09:50:00Z'),
    lostBefore: new Date('2026-11-27T09:30:00Z'),
  },
  waiting: {
    staleBefore: new Date('2026-11-27T09:30:00Z'),
    lostBefore: new Date('2026-11-27T08:00:00Z'),
  },
} satisfies { working: SilenceCutoffs; waiting: SilenceCutoffs };

/** Cutoffs after every row's last update, so any working or waiting row counts as lost. */
export const everythingSilentCutoffs = {
  working: {
    staleBefore: new Date(Date.now() + 60_000),
    lostBefore: new Date(Date.now() + 60_000),
  },
  waiting: {
    staleBefore: new Date(Date.now() + 60_000),
    lostBefore: new Date(Date.now() + 60_000),
  },
} satisfies { working: SilenceCutoffs; waiting: SilenceCutoffs };
