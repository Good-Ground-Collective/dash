import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { BenchSettings } from '#lib/api/benches/bench-settings-contracts.ts';
import BenchSettingsPanel from '#lib/benches-ui/BenchSettingsPanel.svelte';
import { BenchSettingsView } from '#lib/benches/bench-settings-view.ts';

class Settings {
  static of(overrides: Partial<BenchSettings> = {}): BenchSettings {
    return {
      benchId: 'studio-mac',
      name: 'Studio Mac',
      pairerUserId: '10000000-0000-4000-8000-0000000000a0',
      personal: false,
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

const pairer = '10000000-0000-4000-8000-0000000000a0';
const colleague = '10000000-0000-4000-8000-0000000000b0';

/** Server-renders a bench's panel and returns its markup. */
class Panel {
  static draw(props: {
    viewerId: string | null;
    personal?: boolean;
    message?: string;
    messageSetting?: 'personal' | undefined;
  }): string {
    const bench = Settings.of({ personal: props.personal ?? false });
    return render(BenchSettingsPanel, {
      props: {
        bench,
        viewerId: props.viewerId,
        message: props.message ?? null,
        messageSetting: props.messageSetting,
      },
    }).body;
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

describe('BenchSettingsView sharing', () => {
  it.each([
    [false, 'Shared'],
    [true, 'Personal'],
  ])('words a bench with personal %s as %s', (personal, label) => {
    const view = new BenchSettingsView({
      settings: Settings.of({ personal }),
    });

    expect(view.personalLabel).toBe(label);
  });

  it.each([
    [pairer, true],
    [colleague, false],
    [null, false],
  ])('reads viewer %s as the pairer: %s', (viewerId, isPairer) => {
    const view = new BenchSettingsView({ settings: Settings.of() });

    expect(view.viewerIsPairer(viewerId)).toBe(isPairer);
  });
});

describe('BenchSettingsPanel sharing', () => {
  it('draws the switch for the pairer, on when the bench is Personal', () => {
    const body = Panel.draw({ viewerId: pairer, personal: true });

    expect(body).toContain('Personal bench Studio Mac');
    expect(body).toMatch(/role="switch" aria-checked="true"/u);
  });

  it.each([
    { viewerId: colleague, personal: false, pill: 'Shared' },
    { viewerId: colleague, personal: true, pill: 'Personal' },
    { viewerId: null, personal: false, pill: 'Shared' },
  ])(
    'draws only the $pill pill for viewer $viewerId',
    ({ viewerId, personal, pill }) => {
      const body = Panel.draw({ viewerId, personal });

      expect(body).toContain(pill);
      expect(body).not.toContain('role="switch"');
    },
  );

  it.each([undefined, 'personal' as const])(
    'draws a refusal for setting %s once, before the watch list only for the switch',
    (messageSetting) => {
      const body = Panel.draw({
        viewerId: pairer,
        message: 'Refused here',
        messageSetting,
      });

      expect(body.match(/role="alert"/gu)).toHaveLength(1);
      expect(
        body.indexOf('Refused here') < body.indexOf('Processes to watch'),
      ).toBe(messageSetting === 'personal');
    },
  );
});
