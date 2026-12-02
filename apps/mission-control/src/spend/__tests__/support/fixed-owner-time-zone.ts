import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';

/** An owner whose zone a test sets. */
export class FixedOwnerTimeZone implements OwnerTimeZoneReader {
  private readonly timeZone: string;

  constructor(props: { timeZone: string }) {
    this.timeZone = props.timeZone;
  }

  async zone(): Promise<string> {
    return this.timeZone;
  }
}
