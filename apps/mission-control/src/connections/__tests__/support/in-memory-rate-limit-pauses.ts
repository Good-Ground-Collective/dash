import type { RateLimitPauseRepository } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';

/** Connection pauses in memory, held as the Drizzle repository holds them: a later pause stays. */
export class InMemoryRateLimitPauses implements RateLimitPauseRepository {
  private readonly until = new Map<string, Date>();

  async pausedUntil(props: { connectionId: string }): Promise<Date | null> {
    return this.until.get(props.connectionId) ?? null;
  }

  async pause(props: { connectionId: string; until: Date }): Promise<void> {
    const held = this.until.get(props.connectionId);
    if (held === undefined || held < props.until) {
      this.until.set(props.connectionId, props.until);
    }
  }
}
