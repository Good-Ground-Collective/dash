import type { ProviderId, SandboxMark } from '@dash/integrations-core';

import type { TicketRecord } from '#src/objectives/contracts/objective-records.ts';

/** An initiative or epic, as the connection it is taken from holds it. */
export interface HeldObjective {
  id: string;
  connectionId: string;
  provider: ProviderId;
  level: 'initiative' | 'epic';
  url: string;
  /** The mark in the objective's own body, null when it has none. */
  sandbox: SandboxMark | null;
  /** The objective's own tickets, open and closed. */
  tickets: readonly TicketRecord[];
  /**
   * Every ticket of the connection that holds the objective, which a dependency may run through.
   */
  connectionTickets: readonly TicketRecord[];
}
