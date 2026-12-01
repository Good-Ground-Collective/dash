export type BenchPresenceKind = 'online' | 'offline' | 'never';

/** Whether a bench is up, judged from when Mission Control last heard from it. */
export class BenchPresence {
  /** A bench samples every 30 seconds by default, so a few missed reports means it is down. */
  static readonly ONLINE_WITHIN_MINUTES = 5;

  static of(props: {
    lastReportedAt: string | null;
    now: Date;
  }): BenchPresenceKind {
    if (props.lastReportedAt === null) return 'never';
    const silentMs = props.now.getTime() - Date.parse(props.lastReportedAt);
    return silentMs <= BenchPresence.ONLINE_WITHIN_MINUTES * 60 * 1000
      ? 'online'
      : 'offline';
  }

  static label(kind: BenchPresenceKind): string {
    if (kind === 'online') return 'Online';
    if (kind === 'offline') return 'Offline';
    return 'Never reported';
  }
}
