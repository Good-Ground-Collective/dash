const hour = 60 * 60 * 1000;

export type BenchChartRangeId =
  '1h' | '6h' | '24h' | '48h' | '7d' | '30d' | '90d';

export interface BenchChartRangeOption {
  id: BenchChartRangeId;
  label: string;
  durationMs: number;
}

/** How far back the charts on a bench's page can look. The last 48 hours are raw samples and anything further back is 5-minute rollups; Mission Control keeps 90 days. */
export class BenchChartRanges {
  static readonly DEFAULT: BenchChartRangeId = '24h';

  static readonly OPTIONS: readonly BenchChartRangeOption[] = [
    { id: '1h', label: '1 hour', durationMs: hour },
    { id: '6h', label: '6 hours', durationMs: 6 * hour },
    { id: '24h', label: '24 hours', durationMs: 24 * hour },
    { id: '48h', label: '48 hours', durationMs: 48 * hour },
    { id: '7d', label: '7 days', durationMs: 7 * 24 * hour },
    { id: '30d', label: '30 days', durationMs: 30 * 24 * hour },
    { id: '90d', label: '90 days', durationMs: 90 * 24 * hour },
  ];

  /** The range ending at `now`. */
  static window(props: { id: BenchChartRangeId; now: Date }) {
    const option = BenchChartRanges.OPTIONS.find(({ id }) => id === props.id);
    const durationMs = option?.durationMs ?? hour;
    return {
      from: new Date(props.now.getTime() - durationMs),
      to: props.now,
    };
  }

  /** Whether the range reaches past the last 48 hours, so it is shown as 5-minute rollups. */
  static isRollupRange(id: BenchChartRangeId): boolean {
    const option = BenchChartRanges.OPTIONS.find(
      (candidate) => candidate.id === id,
    );
    return option !== undefined && option.durationMs > 48 * hour;
  }

  static isRangeId(value: string): value is BenchChartRangeId {
    return BenchChartRanges.OPTIONS.some(({ id }) => id === value);
  }
}
