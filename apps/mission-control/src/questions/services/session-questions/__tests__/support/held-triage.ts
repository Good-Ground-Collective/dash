import { z } from 'zod';

import {
  type HeartbeatTriageOutcome,
  type NeedsYouTriage,
} from '#src/agents/services/needs-you-triage/needs-you-triage.ts';

const heldTriagePropsSchema = z.object({
  triaging: z.custom<NeedsYouTriage>(),
});

/** Triage that can keep a heartbeat's transaction open after its work, until `release`, and keeps what each triage did. */
export class HeldTriage implements NeedsYouTriage {
  readonly outcomes: HeartbeatTriageOutcome[] = [];
  private readonly triaging: NeedsYouTriage;
  private readonly entered = Promise.withResolvers<void>();
  private readonly gate = Promise.withResolvers<void>();
  private holding = false;

  constructor(props: z.input<typeof heldTriagePropsSchema>) {
    this.triaging = heldTriagePropsSchema.parse(props).triaging;
  }

  /** Makes the next triage wait after its work, and answers once that work is done. */
  holdNext(): Promise<void> {
    this.holding = true;
    return this.entered.promise;
  }

  release(): void {
    this.gate.resolve();
  }

  async triage(
    props: Parameters<NeedsYouTriage['triage']>[0],
  ): Promise<HeartbeatTriageOutcome> {
    const outcome = await this.triaging.triage(props);
    this.outcomes.push(outcome);
    if (this.holding) {
      this.holding = false;
      this.entered.resolve();
      await this.gate.promise;
    }
    return outcome;
  }

  announce(outcome: HeartbeatTriageOutcome): Promise<void> {
    return this.triaging.announce(outcome);
  }

  sessionLost(
    props: Parameters<NeedsYouTriage['sessionLost']>[0],
  ): ReturnType<NeedsYouTriage['sessionLost']> {
    return this.triaging.sessionLost(props);
  }

  announceSessionLost(
    outcome: Parameters<NeedsYouTriage['announceSessionLost']>[0],
  ): Promise<void> {
    return this.triaging.announceSessionLost(outcome);
  }
}
