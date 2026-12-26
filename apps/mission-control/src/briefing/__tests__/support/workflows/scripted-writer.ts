import {
  worstCaseMicroUsd,
  written,
} from '#src/briefing/__tests__/support/workflows/written-briefing.ts';
import type { BriefingWritten } from '#src/briefing/contracts/briefing-written.ts';
import type { BriefingWriter } from '#src/briefing/services/briefing-writer/briefing-writer.ts';

/** Writes what the test queued, and while held each write waits for the test to release it. */
export class ScriptedWriter implements BriefingWriter {
  calls = 0;
  held = false;
  private readonly outcomes: (BriefingWritten | Error)[] = [];
  private readonly holds: PromiseWithResolvers<undefined>[] = [];

  async write(): Promise<BriefingWritten> {
    this.calls += 1;
    if (this.held) {
      const hold = Promise.withResolvers<undefined>();
      this.holds.push(hold);
      await hold.promise;
    }
    const outcome = this.outcomes.shift() ?? written;
    if (outcome instanceof Error) {
      throw outcome;
    }
    return outcome;
  }

  worstCaseCostMicroUsd(): number {
    return worstCaseMicroUsd;
  }

  queue(outcome: BriefingWritten | Error): void {
    this.outcomes.push(outcome);
  }

  release(): void {
    this.held = false;
    for (const hold of this.holds.splice(0)) {
      hold.resolve(undefined);
    }
  }

  reset(): void {
    this.release();
    this.calls = 0;
    this.outcomes.length = 0;
  }
}
