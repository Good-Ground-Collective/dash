import type { ProviderId, SandboxMark } from '@dash/integrations-core';

import type {
  EpicRecord,
  TicketRecord,
} from '#src/objectives/contracts/objective-records.ts';

/** An epic of a held initiative, with the mark in its own body. */
export type HeldEpic = Pick<
  EpicRecord,
  'nodeId' | 'title' | 'url' | 'state'
> & { sandbox: SandboxMark | null };

/** An initiative or epic, as the connection it is taken from holds it. */
export interface HeldObjective {
  id: string;
  connectionId: string;
  provider: ProviderId;
  /** The Jira site that connection reads, or null for a tracker with no site. */
  site: string | null;
  level: 'initiative' | 'epic';
  title: string;
  url: string;
  /** The mark in the objective's own body, null when it has none. */
  sandbox: SandboxMark | null;
  /** An initiative's epics, open and closed. An epic has none. */
  epics: readonly HeldEpic[];
  /** The objective's own tickets, open and closed. */
  tickets: readonly TicketRecord[];
  /**
   * Every ticket of the connection that holds the objective, which a dependency may run through.
   */
  connectionTickets: readonly TicketRecord[];
}
