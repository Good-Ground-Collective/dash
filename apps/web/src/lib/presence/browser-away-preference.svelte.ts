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

  constructor(props: BrowserAwayPreferenceProps) {
    this.client = browserAwayPreferencePropsSchema.parse(props).client;
  }

  get away(): boolean {
    return this.current;
  }

  get failure(): string | null {
    return this.problem;
  }

  async choose(away: boolean): Promise<void> {
    const before = this.current;
    this.current = away;
    this.problem = null;
    this.switching += 1;
    try {
      this.current = (await this.client.set({ away })).away;
    } catch (error) {
      console.warn(`Mission Control did not store I’m away: ${String(error)}`);
      this.current = before;
      this.problem = AwayWording.FAILURE;
    } finally {
      this.switching -= 1;
    }
  }

  /** Takes what Mission Control says, from a live event. A switch still in flight keeps what the person just chose. */
  apply(presence: Pick<Presence, 'away'>): void {
    if (this.switching > 0) return;
    this.current = presence.away;
    this.problem = null;
  }

  /** Reads the choice from Mission Control. A failed read leaves what the pages show as it was. */
  async refresh(): Promise<void> {
    try {
      this.apply(await this.client.read());
    } catch (error) {
      console.warn(`Mission Control did not send I’m away: ${String(error)}`);
    }
  }
}
