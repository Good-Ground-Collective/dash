import type { BenchOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';

/** The processes a bench watches until someone changes its list, per operating system. Editing this list reaches every bench that hasn't overridden it. */
export const defaultWatchLists = {
  darwin: [
    'herdr',
    'claude',
    'codex',
    'docker',
    'com.docker.backend',
    'ollama',
  ],
  linux: ['herdr', 'claude', 'codex', 'docker', 'dockerd', 'ollama'],
} as const satisfies Record<BenchOperatingSystem, readonly string[]>;

/** How often a bench samples its metrics until someone changes it. */
export const defaultSamplingIntervalSeconds = 30;

/** The sampling interval range a person may set. */
export const samplingIntervalLimits = { min: 1, max: 3600 } as const;

/** Most names a bench may add to, or remove from, its defaults. Twice this still fits the 256 names `bench.config` allows. */
export const maxOverrideNames = 128;
