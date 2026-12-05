import { z } from 'zod';
import type { Presence } from '#lib/api/presence/presence-contracts.ts';
import type { PresenceSettingsClient } from '#lib/api/presence/presence-settings.ts';
import type { AwayPreference } from '#lib/presence/away-preference.ts';
import { AwayWording } from '#lib/presence/away-wording.ts';

export const browserAwayPreferencePropsSchema = z.object({
  client: z.custom<PresenceSettingsClient>(
    (value) => value instanceof Object && 'read' in value && 'set' in value,
  ),
});

export type BrowserAwayPreferenceProps = z.input<
  typeof browserAwayPreferencePropsSchema
>;

/** Holds the person's I’m away choice for every page, off until Mission Control says otherwise. */
export class BrowserAwayPreferenceSvelte implements AwayPreference {
  private readonly client: PresenceSettingsClient;
  private current = $state(false);
  private problem = $state<string | null>(null);
  private switching = 0;
  private latest = 0;
  private generation = 0;
  private confirmed = false;
  private queue: Promise<void> = Promise.resolve();
  private signedInSession = false;

  constructor(props: BrowserAwayPreferenceProps) {
    this.client = browserAwayPreferencePropsSchema.parse(props).client;
  }

  get away(): boolean {
    return this.current;
  }

  get failure(): string | null {
    return this.problem;
  }

  /**
   * Shows a choice at once and stores it. Writes go to Mission Control one at a time, in the order chosen,
   * and a choice a newer one has replaced is never sent, so the last choice is what ends up stored.
   */
  choose(away: boolean): Promise<void> {
    this.current = away;
    this.problem = null;
    this.latest += 1;
    this.generation += 1;
    const mine = this.latest;
    const turn =
      this.switching === 0
        ? this.store({ away, mine })
        : this.queue.then(() => this.store({ away, mine }));
    this.switching += 1;
    this.queue = turn.finally(() => {
      this.switching -= 1;
    });
    return turn;
  }

  /** Takes what Mission Control says, from a live event. A switch still in flight keeps what the person just chose. */
  apply(presence: Pick<Presence, 'away'>): void {
    if (this.switching > 0) return;
    this.generation += 1;
    this.confirmed = presence.away;
    this.current = presence.away;
    this.problem = null;
  }

  /** Follows whether a person is signed in: reads the choice once on signing in, and never while signed out. */
  follow(props: { signedIn: boolean }): void {
    if (props.signedIn === this.signedInSession) return;
    this.signedInSession = props.signedIn;
    if (props.signedIn) void this.refresh();
  }

  /**
   * Reads the choice from Mission Control. A failed read leaves what the pages show as it was, and so does
   * a read that a choice, a stored write or a live event overtook while it was on its way.
   */
  async refresh(): Promise<void> {
    const issuedAt = this.generation;
    try {
      const presence = await this.client.read();
      if (issuedAt === this.generation) this.apply(presence);
    } catch (error) {
      console.warn(`Mission Control did not send I’m away: ${String(error)}`);
    }
  }

  private async store(props: { away: boolean; mine: number }): Promise<void> {
    if (props.mine !== this.latest) return;
    try {
      await this.settle(props);
    } finally {
      this.generation += 1;
    }
  }

  private async settle(props: { away: boolean; mine: number }): Promise<void> {
    try {
      const stored = (await this.client.set({ away: props.away })).away;
      this.confirmed = stored;
      if (props.mine === this.latest) this.current = stored;
    } catch (error) {
      console.warn(`Mission Control did not store I’m away: ${String(error)}`);
      if (props.mine !== this.latest) return;
      this.current = this.confirmed;
      this.problem = AwayWording.FAILURE;
    }
  }
}
