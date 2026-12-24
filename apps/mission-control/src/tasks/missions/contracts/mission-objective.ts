import type { TicketRecord } from '#src/objectives/contracts/objective-records.ts';

/** An initiative or epic as a mission would work it. */
export interface MissionObjective {
  id: string;
  provider: string;
  level: 'initiative' | 'epic';
  url: string;
  /** The objective's own tickets, open and closed. */
  tickets: readonly TicketRecord[];
  /**
   * Every ticket of the connection that holds the objective, which a dependency may run through.
   */
  connectionTickets: readonly TicketRecord[];
}
