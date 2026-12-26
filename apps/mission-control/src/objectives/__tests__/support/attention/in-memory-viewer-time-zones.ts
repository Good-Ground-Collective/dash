import type { ViewerTimeZoneReader } from '#src/auth/repositories/viewer-time-zones/viewer-time-zone-reader.ts';
import { IanaTimeZones } from '#src/auth/definitions/time-zones/time-zones.ts';

/** Each person's time zone in memory, the fallback zone for one a test has not placed. */
export class InMemoryViewerTimeZones implements ViewerTimeZoneReader {
  readonly zones = new Map<string, string>();

  async zoneOf(props: { personId: string }): Promise<string> {
    return this.zones.get(props.personId) ?? IanaTimeZones.FALLBACK;
  }
}
