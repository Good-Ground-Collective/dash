import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { IanaTimeZones } from '#src/auth/definitions/time-zones/time-zones.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const readerPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface ViewerTimeZoneReader {
  /** The person's time zone, or the fallback zone when none the runtime knows is stored. */
  zoneOf(props: { personId: string }): Promise<string>;
}

export class DrizzleViewerTimeZoneReader implements ViewerTimeZoneReader {
  private readonly database: Database;

  constructor(props: z.input<typeof readerPropsSchema>) {
    this.database = readerPropsSchema.parse(props).database;
  }

  async zoneOf(props: { personId: string }): Promise<string> {
    const [person] = await this.database.system
      .select({ timeZone: userTable.timeZone })
      .from(userTable)
      .where(eq(userTable.id, props.personId));
    return person !== undefined && IanaTimeZones.knows(person.timeZone)
      ? person.timeZone
      : IanaTimeZones.FALLBACK;
  }
}
