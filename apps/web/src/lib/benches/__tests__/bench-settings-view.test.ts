import { describe, expect, it } from 'vitest';
import type { BenchSettings } from '#lib/api/benches/bench-settings-contracts.ts';
import { BenchSettingsView } from '#lib/benches/bench-settings-view.ts';

class Settings {
  static of(overrides: Partial<BenchSettings> = {}): BenchSettings {
    return {
      benchId: 'studio-mac',
      name: 'Studio Mac',
      os: 'darwin',
      defaults: { watchList: ['herdr', 'claude'], samplingIntervalSeconds: 30 },
      overrides: { added: [], removed: [], samplingIntervalSeconds: null },
      effective: {
        watchList: ['herdr', 'claude'],
        samplingIntervalSeconds: 30,
      },
      ...overrides,
    };
  }
}

describe('BenchSettingsView', () => {
  it('lists the defaults as defaults and names the OS in the reset', () => {
    const view = new BenchSettingsView({ settings: Settings.of() });

    expect(view.osLabel).toBe('macOS');
    expect(view.watching).toEqual([
      { name: 'herdr', origin: 'default' },
      { name: 'claude', origin: 'default' },
    ]);
    expect(view.skipped).toEqual([]);
    expect(view.changesWatchList).toBe(false);
    expect(view.resetLabel).toBe('Reset to macOS defaults');
    expect(view.intervalSummary).toBe('Every 30 seconds (default)');
  });

  it('marks what the bench added, lists what it skips, and says when the interval is its own', () => {
    const view = new BenchSettingsView({
      settings: Settings.of({
        overrides: {
          added: ['ollama'],
          removed: ['claude'],
          samplingIntervalSeconds: 1,
        },
        effective: {
          watchList: ['herdr', 'ollama'],
          samplingIntervalSeconds: 1,
        },
      }),
    });

    expect(view.watching).toEqual([
      { name: 'herdr', origin: 'default' },
      { name: 'ollama', origin: 'added' },
    ]);
    expect(view.skipped).toEqual(['claude']);
    expect(view.changesWatchList).toBe(true);
    expect(view.intervalSummary).toBe('Every 1 second');
  });

  it('lists only what the bench added while its OS is unknown', () => {
    const view = new BenchSettingsView({
      settings: Settings.of({
        os: null,
        defaults: { watchList: null, samplingIntervalSeconds: 30 },
        overrides: {
          added: ['ollama'],
          removed: [],
          samplingIntervalSeconds: null,
        },
        effective: { watchList: null, samplingIntervalSeconds: 30 },
      }),
    });

    expect(view.osLabel).toBeNull();
    expect(view.watching).toEqual([{ name: 'ollama', origin: 'added' }]);
    expect(view.resetLabel).toBe('Reset to defaults');
  });
});
