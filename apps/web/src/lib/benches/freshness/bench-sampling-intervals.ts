import type { BenchSettings } from '#lib/api/benches/bench-settings-contracts.ts';
import type { BenchSettingsState } from '#lib/benches/bench-settings-view.ts';

/** How often each bench samples, by bench id, as its settings say. */
export class BenchSamplingIntervals {
  /** Empty when the settings couldn't be read, so every bench is judged by the default windows. */
  static of(settings: BenchSettingsState): Map<string, number> {
    if (settings.status !== 'loaded') return new Map();
    return BenchSamplingIntervals.from(settings.benches);
  }

  static from(benches: readonly BenchSettings[]): Map<string, number> {
    return new Map(
      benches.map((bench) => [
        bench.benchId,
        bench.effective.samplingIntervalSeconds,
      ]),
    );
  }
}
