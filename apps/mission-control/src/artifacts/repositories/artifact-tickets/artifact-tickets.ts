import { z } from 'zod';

import type { ArtifactTicketMatch } from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactHistories } from '#src/artifacts/repositories/artifacts/artifact-histories.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleArtifactTicketsPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The artifacts agents published about tickets. */
export interface ArtifactTickets {
  /** The newest artifacts, at most `limit`, reported by accounts `ownerUserId` owns whose ticket is one of `refs` (see `TicketRef`), newest first. An artifact's ticket is its own `links.ticket`, or when it has none the ticket of its question. An artifact with no accepted version is left out. */
  forTicketRefs(props: {
    ownerUserId: string;
    refs: ReadonlySet<string>;
    limit: number;
  }): Promise<ArtifactTicketMatch[]>;
}

export class DrizzleArtifactTickets implements ArtifactTickets {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleArtifactTicketsPropsSchema>) {
    this.database = drizzleArtifactTicketsPropsSchema.parse(props).database;
  }

  async forTicketRefs(props: {
    ownerUserId: string;
    refs: ReadonlySet<string>;
    limit: number;
  }): Promise<ArtifactTicketMatch[]> {
    return ArtifactHistories.forTicketRefs({
      executor: this.database.orm,
      ...props,
    });
  }
}
