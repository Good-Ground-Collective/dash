import type { SummarySettingsClient } from '#lib/api/summaries/summary-settings.ts';
import type { SummaryPreference } from '#lib/summaries/summary-preference.ts';

/** Holds the person's summary choice for every page, off until Mission Control says otherwise. */
export class BrowserSummaryPreferenceSvelte implements SummaryPreference {
  private choice = $state(false);

  get enabled(): boolean {
    return this.choice;
  }

  set(enabled: boolean): void {
    this.choice = enabled;
  }

  /** Reads the choice from Mission Control. A failed read leaves what the pages show as it was. */
  async refresh(client: Pick<SummarySettingsClient, 'read'>): Promise<void> {
    try {
      this.choice = (await client.read()).enabled;
    } catch (error) {
      console.warn(
        `Mission Control did not send summary settings: ${String(error)}`,
      );
    }
  }
}
