import { describe, expect, it } from 'vitest';

import { EffectiveBenchConfig } from '#src/benches/services/effective-bench-config/effective-bench-config.ts';

const noOverrides = EffectiveBenchConfig.noOverrides();

describe('EffectiveBenchConfig watchList', () => {
  it('is the defaults for a bench with no overrides', () => {
    expect(
      EffectiveBenchConfig.watchList({
        defaults: ['herdr', 'claude'],
        overrides: noOverrides,
      }),
    ).toEqual(['herdr', 'claude']);
  });

  it('drops removed defaults, then lists added names after them without repeating one', () => {
    expect(
      EffectiveBenchConfig.watchList({
        defaults: ['herdr', 'claude', 'codex'],
        overrides: {
          added: ['htop', 'claude'],
          removed: ['herdr'],
          samplingIntervalSeconds: null,
        },
      }),
    ).toEqual(['claude', 'codex', 'htop']);
  });

  it('keeps the overrides when the defaults change, so only the bench’s own changes stand out', () => {
    const overrides = {
      added: ['htop'],
      removed: ['herdr'],
      samplingIntervalSeconds: null,
    };

    const before = EffectiveBenchConfig.watchList({
      defaults: ['herdr', 'claude'],
      overrides,
    });
    const after = EffectiveBenchConfig.watchList({
      defaults: ['herdr', 'claude', 'ollama'],
      overrides,
    });

    expect(before).toEqual(['claude', 'htop']);
    expect(after).toEqual(['claude', 'ollama', 'htop']);
  });
});

describe('EffectiveBenchConfig samplingIntervalSeconds', () => {
  it('is 30 seconds until the bench sets its own', () => {
    expect(EffectiveBenchConfig.samplingIntervalSeconds(noOverrides)).toBe(30);
    expect(
      EffectiveBenchConfig.samplingIntervalSeconds({
        ...noOverrides,
        samplingIntervalSeconds: 5,
      }),
    ).toBe(5);
  });
});
