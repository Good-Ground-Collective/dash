import type { SilenceCutoffs } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';

type Sweep = { working: SilenceCutoffs; waiting: SilenceCutoffs };

export class SweepCutoffs {
  /** A sweep at 10:00 on 2026-11-27 with the production thresholds: working is stale after 10 minutes and lost after 30, waiting after 30 minutes and 2 hours. */
  static readonly PRODUCTION = {
    working: {
      staleBefore: new Date('2026-11-27T09:50:00Z'),
      lostBefore: new Date('2026-11-27T09:30:00Z'),
    },
    waiting: {
      staleBefore: new Date('2026-11-27T09:30:00Z'),
      lostBefore: new Date('2026-11-27T08:00:00Z'),
    },
  } satisfies Sweep;

  /** Cutoffs after every row's last update as of this call, so any working or waiting row counts as lost. */
  static everythingSilent(): Sweep {
    const after = new Date(Date.now() + 60_000);
    return {
      working: { staleBefore: after, lostBefore: after },
      waiting: { staleBefore: after, lostBefore: after },
    };
  }
}
