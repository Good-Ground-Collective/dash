import { describe, expect, it } from 'vitest';
import type { BenchOverrides } from '#lib/api/benches/bench-settings-contracts.ts';
import { BenchWatchEdits } from '#lib/benches/bench-watch-edits.ts';

const defaults = ['herdr', 'claude', 'docker'];
const none: BenchOverrides = {
  added: [],
  removed: [],
  samplingIntervalSeconds: null,
};

describe('BenchWatchEdits add', () => {
  it('adds a name the defaults lack, once', () => {
    const added = BenchWatchEdits.apply({
      overrides: none,
      defaults,
      edit: { kind: 'add', name: 'ollama' },
    });

    expect(added.added).toEqual(['ollama']);
    expect(
      BenchWatchEdits.apply({
        overrides: added,
        defaults,
        edit: { kind: 'add', name: 'ollama' },
      }),
    ).toEqual(added);
  });

  it('keeps nothing for a default the bench already watches', () => {
    expect(
      BenchWatchEdits.apply({
        overrides: none,
        defaults,
        edit: { kind: 'add', name: 'claude' },
      }),
    ).toEqual(none);
  });

  it('stops skipping a default that was removed, instead of adding it twice', () => {
    expect(
      BenchWatchEdits.apply({
        overrides: { ...none, removed: ['claude'] },
        defaults,
        edit: { kind: 'add', name: 'claude' },
      }),
    ).toEqual(none);
  });

  it('adds a name while the defaults are unknown', () => {
    expect(
      BenchWatchEdits.apply({
        overrides: none,
        defaults: null,
        edit: { kind: 'add', name: 'claude' },
      }).added,
    ).toEqual(['claude']);
  });
});

describe('BenchWatchEdits remove, restore and reset', () => {
  it('skips a default, and drops a name the bench itself added', () => {
    const skipped = BenchWatchEdits.apply({
      overrides: { ...none, added: ['ollama'] },
      defaults,
      edit: { kind: 'remove', name: 'docker' },
    });
    const dropped = BenchWatchEdits.apply({
      overrides: skipped,
      defaults,
      edit: { kind: 'remove', name: 'ollama' },
    });

    expect(skipped).toMatchObject({ added: ['ollama'], removed: ['docker'] });
    expect(dropped).toMatchObject({ added: [], removed: ['docker'] });
  });
});

describe('BenchWatchEdits unknown names, restore and reset', () => {
  it('ignores removing a name that was never watched', () => {
    expect(
      BenchWatchEdits.apply({
        overrides: none,
        defaults,
        edit: { kind: 'remove', name: 'unknown' },
      }),
    ).toEqual(none);
    expect(
      BenchWatchEdits.apply({
        overrides: none,
        defaults: null,
        edit: { kind: 'remove', name: 'claude' },
      }),
    ).toEqual(none);
  });

  it('watches a skipped default again', () => {
    expect(
      BenchWatchEdits.apply({
        overrides: { ...none, removed: ['docker', 'claude'] },
        defaults,
        edit: { kind: 'restore', name: 'docker' },
      }).removed,
    ).toEqual(['claude']);
  });

  it('resets the watch list to the defaults and leaves the interval', () => {
    expect(
      BenchWatchEdits.apply({
        overrides: {
          added: ['ollama'],
          removed: ['docker'],
          samplingIntervalSeconds: 10,
        },
        defaults,
        edit: { kind: 'reset' },
      }),
    ).toEqual({ added: [], removed: [], samplingIntervalSeconds: 10 });
  });

  it('sets the interval, or clears it for the default', () => {
    const set = BenchWatchEdits.apply({
      overrides: none,
      defaults,
      edit: { kind: 'interval', seconds: 90 },
    });

    expect(set.samplingIntervalSeconds).toBe(90);
    expect(
      BenchWatchEdits.apply({
        overrides: set,
        defaults,
        edit: { kind: 'interval', seconds: null },
      }).samplingIntervalSeconds,
    ).toBeNull();
  });
});

describe('BenchWatchEdits remove of an added default', () => {
  it('removes an added default in one edit by dropping it from added and skipping it', () => {
    expect(
      BenchWatchEdits.apply({
        overrides: { ...none, added: ['claude'] },
        defaults,
        edit: { kind: 'remove', name: 'claude' },
      }),
    ).toEqual({
      added: [],
      removed: ['claude'],
      samplingIntervalSeconds: null,
    });
  });
});
