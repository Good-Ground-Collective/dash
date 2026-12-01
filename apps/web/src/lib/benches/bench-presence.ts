import { BenchFreshness } from '#lib/benches/freshness/bench-freshness.ts';

export type BenchPresenceKind = 'online' | 'offline' | 'never';

/** Whether a bench is up, judged from when Mission Control last heard from it. */
export class BenchPresence {
  static of(props: {
    lastReportedAt: string | null;
    samplingIntervalSeconds: number | null;
    now: Date;
  }): BenchPresenceKind {
    if (props.lastReportedAt === null) return 'never';
    const silentMs = props.now.getTime() - Date.parse(props.lastReportedAt);
    return silentMs <=
      BenchFreshness.onlineWindowMs(props.samplingIntervalSeconds)
      ? 'online'
      : 'offline';
  }

  static label(kind: BenchPresenceKind): string {
    if (kind === 'online') return 'Online';
    if (kind === 'offline') return 'Offline';
    return 'Never reported';
  }
}
