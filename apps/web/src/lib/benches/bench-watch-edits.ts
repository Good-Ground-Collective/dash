import type { BenchOverrides } from '#lib/api/benches/bench-settings-contracts.ts';

/** One change a person makes to what a bench watches. */
export type BenchWatchEdit =
  | { kind: 'add'; name: string }
  | { kind: 'remove'; name: string }
  | { kind: 'restore'; name: string }
  | { kind: 'reset' }
  | { kind: 'interval'; seconds: number | null };

/**
 * A bench's overrides after an edit. Overrides hold only what differs from the OS defaults, so
 * adding a default that was skipped just stops skipping it, and removing a name the bench added
 * just stops adding it.
 */
export class BenchWatchEdits {
  /** `defaults` is `null` while the bench hasn't reported its OS: then only names the bench itself added can be removed. */
  static apply(props: {
    overrides: BenchOverrides;
    defaults: readonly string[] | null;
    edit: BenchWatchEdit;
  }): BenchOverrides {
    const { overrides, defaults, edit } = props;
    if (edit.kind === 'reset') {
      return { ...overrides, added: [], removed: [] };
    }
    if (edit.kind === 'interval') {
      return { ...overrides, samplingIntervalSeconds: edit.seconds };
    }
    if (edit.kind === 'restore') {
      return {
        ...overrides,
        removed: overrides.removed.filter((name) => name !== edit.name),
      };
    }
    if (edit.kind === 'add') {
      return BenchWatchEdits.add({ overrides, defaults, name: edit.name });
    }
    return BenchWatchEdits.remove({ overrides, defaults, name: edit.name });
  }

  private static add(props: {
    overrides: BenchOverrides;
    defaults: readonly string[] | null;
    name: string;
  }): BenchOverrides {
    const { overrides, defaults, name } = props;
    if (overrides.removed.includes(name)) {
      return {
        ...overrides,
        removed: overrides.removed.filter((skipped) => skipped !== name),
      };
    }
    if (overrides.added.includes(name) || defaults?.includes(name) === true) {
      return overrides;
    }
    return { ...overrides, added: [...overrides.added, name] };
  }

  private static remove(props: {
    overrides: BenchOverrides;
    defaults: readonly string[] | null;
    name: string;
  }): BenchOverrides {
    const { overrides, defaults, name } = props;
    if (overrides.added.includes(name)) {
      return {
        ...overrides,
        added: overrides.added.filter((added) => added !== name),
      };
    }
    if (
      defaults?.includes(name) === true &&
      !overrides.removed.includes(name)
    ) {
      return { ...overrides, removed: [...overrides.removed, name] };
    }
    return overrides;
  }
}
