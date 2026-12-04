import type { Presence } from '#src/presence/contracts/presence.ts';
import type { UserPresenceRepository } from '#src/presence/repositories/user-presence/user-presence-repository.ts';

/** Each person's I’m away in memory. */
export class InMemoryUserPresence implements UserPresenceRepository {
  private readonly choices = new Map<string, Presence>();

  async read(props: { userId: string }): Promise<Presence> {
    return this.choices.get(props.userId) ?? { away: false, updatedAt: null };
  }

  async setAway(props: { userId: string; away: boolean }): Promise<Presence> {
    const stored = {
      away: props.away,
      updatedAt: new Date().toISOString(),
    };
    this.choices.set(props.userId, stored);
    return stored;
  }
}
