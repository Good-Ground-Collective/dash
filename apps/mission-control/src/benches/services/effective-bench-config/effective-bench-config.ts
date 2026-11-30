import type { BenchConfigOverrides } from '#src/benches/contracts/bench-config.ts';
import { defaultSamplingIntervalSeconds } from '#src/benches/definitions/bench-config-defaults/bench-config-defaults.ts';

/** What a bench watches and how often it samples: its OS defaults with its overrides laid over them. */
export class EffectiveBenchConfig {
  /** The `defaults` without the names the bench removed, in default order, then the names it added in the order it added them. A name the defaults already hold isn't listed twice. */
  static watchList(props: {
    defaults: readonly string[];
    overrides: BenchConfigOverrides;
  }): string[] {
    const kept = props.defaults.filter(
      (name) => !props.overrides.removed.includes(name),
    );
    return [...new Set([...kept, ...props.overrides.added])];
  }

  /** The bench's own interval, or the default one. */
  static samplingIntervalSeconds(overrides: BenchConfigOverrides): number {
    return overrides.samplingIntervalSeconds ?? defaultSamplingIntervalSeconds;
  }

  /** What a bench that changes nothing has. */
  static noOverrides(): BenchConfigOverrides {
    return { added: [], removed: [], samplingIntervalSeconds: null };
  }
}
