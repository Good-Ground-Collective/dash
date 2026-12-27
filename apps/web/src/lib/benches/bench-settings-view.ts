import { z } from 'zod';
import type {
  BenchOperatingSystem,
  BenchSettings,
} from '#lib/api/benches/bench-settings-contracts.ts';

/** What the page got from Mission Control: the person's benches, `no-active-workspace` for a person who has none, or `failed` when they couldn't be read. */
export type BenchSettingsState =
  | { status: 'loaded'; benches: BenchSettings[] }
  | { status: 'no-active-workspace' }
  | { status: 'failed' };

export interface WatchedProcess {
  name: string;
  /** `default` comes from the OS's default list, `added` from this bench's own changes. */
  origin: 'default' | 'added';
}

const viewPropsSchema = z.object({ settings: z.custom<BenchSettings>() });

const osLabels = {
  darwin: 'macOS',
  linux: 'Linux',
} satisfies Record<BenchOperatingSystem, string>;

/** One bench's settings as the panel words them. */
export class BenchSettingsView {
  private readonly settings: BenchSettings;

  constructor(props: z.input<typeof viewPropsSchema>) {
    this.settings = viewPropsSchema.parse(props).settings;
  }

  /** “macOS”, or `null` before the bench has reported its OS. */
  get osLabel(): string | null {
    return this.settings.os === null ? null : osLabels[this.settings.os];
  }

  get personalLabel(): 'Personal' | 'Shared' {
    return this.settings.personal ? 'Personal' : 'Shared';
  }

  /** What the daemon watches. Before the OS is known only the names the bench added are listed, because the defaults depend on it. */
  get watching(): WatchedProcess[] {
    const { effective, defaults, overrides } = this.settings;
    if (effective.watchList === null) {
      return overrides.added.map((name) => ({ name, origin: 'added' }));
    }
    return effective.watchList.map((name) => ({
      name,
      origin:
        overrides.added.includes(name) &&
        defaults.watchList?.includes(name) !== true
          ? 'added'
          : 'default',
    }));
  }

  /** Default processes this bench skips. */
  get skipped(): string[] {
    return this.settings.overrides.removed;
  }

  /** Whether the bench differs from the defaults in what it watches. */
  get changesWatchList(): boolean {
    return (
      this.settings.overrides.added.length > 0 ||
      this.settings.overrides.removed.length > 0
    );
  }

  /** “Every 30 seconds (default)” or “Every 10 seconds”. */
  get intervalSummary(): string {
    const seconds = this.settings.effective.samplingIntervalSeconds;
    const unit = seconds === 1 ? 'second' : 'seconds';
    const own = this.settings.overrides.samplingIntervalSeconds !== null;
    return `Every ${seconds} ${unit}${own ? '' : ' (default)'}`;
  }

  /** The label of the reset button. */
  get resetLabel(): string {
    return this.osLabel === null
      ? 'Reset to defaults'
      : `Reset to ${this.osLabel} defaults`;
  }

  /** Only the person who paired the bench may mark it Personal or Shared. */
  viewerIsPairer(viewerId: string | null): boolean {
    return viewerId === this.settings.pairerUserId;
  }
}
