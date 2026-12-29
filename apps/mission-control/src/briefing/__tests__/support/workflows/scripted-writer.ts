import {
  worstCaseMicroUsd,
  written,
} from '#src/briefing/__tests__/support/workflows/written-briefing.ts';
import type { BriefingSnapshotDigest } from '#src/briefing/contracts/briefing-snapshot.ts';
import type { BriefingWritten } from '#src/briefing/contracts/briefing-written.ts';
import type { BriefingWriter } from '#src/briefing/services/briefing-writer/briefing-writer.ts';
import type { BriefingModel } from '#src/platform/definitions/config/briefing-environment.ts';
import { OpenAiCost } from '#src/spend/services/open-ai-cost/open-ai-cost.ts';

/**
 * Writes what the test queued, or else `written` as the model asked would charge for it. While
 * held each write waits for the test to release it.
 */
export class ScriptedWriter implements BriefingWriter {
  calls = 0;
  /** The models whose worst case was asked for, in order. */
  readonly checked: string[] = [];
  held = false;
  private readonly outcomes: (BriefingWritten | Error)[] = [];
  private readonly holds: PromiseWithResolvers<undefined>[] = [];

  async write(
    _snapshot: BriefingSnapshotDigest,
    { model, prices }: BriefingModel,
  ): Promise<BriefingWritten> {
    this.calls += 1;
    if (this.held) {
      const hold = Promise.withResolvers<undefined>();
      this.holds.push(hold);
      await hold.promise;
    }
    const outcome = this.outcomes.shift() ?? {
      ...written,
      model,
      prices,
      costMicroUsd: OpenAiCost.price({ tokens: written.tokens, prices }),
    };
    if (outcome instanceof Error) {
      throw outcome;
    }
    return outcome;
  }

  worstCaseCostMicroUsd(
    _snapshot: BriefingSnapshotDigest,
    { model }: BriefingModel,
  ): number {
    this.checked.push(model);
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
    this.checked.length = 0;
    this.outcomes.length = 0;
  }
}
