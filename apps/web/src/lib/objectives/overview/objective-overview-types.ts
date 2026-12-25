import type { AgentTone } from '#lib/agents/agent-wording.ts';
import type { ObjectiveDetailProgress } from '#lib/objectives/objective-detail.ts';

/** Where an epic stands in its initiative. `empty` is an epic with no tickets yet. */
export type OverviewEpicState = 'done' | 'now' | 'next' | 'later' | 'empty';

/** One ticket as the Overview lists it. */
export interface OverviewTicket {
  id: string;
  title: string;
  href: string;
  /** The tracker's own name for the ticket's status. */
  status: string;
  tone: AgentTone;
}

/** The first tickets of an epic, and how many more the tracker holds. */
export interface OverviewTicketList {
  tickets: OverviewTicket[];
  moreCount: number;
  /** What the “N more” link is called for someone who hears it out of its list. */
  moreName: string;
  moreHref: string;
}

/** One epic of an initiative as its Overview row shows it. */
export interface OverviewEpicRow extends OverviewTicketList {
  id: string;
  title: string;
  /** The GitHub number as `#12`, or the Jira key. */
  ref: string;
  progress: ObjectiveDetailProgress | null;
  /** “3 of 5”. */
  count: string;
  state: OverviewEpicState;
  stateLabel: string;
  tone: AgentTone;
}

/** An epic Dash may not have read every ticket of. */
export interface OverviewIncompleteEpic {
  id: string;
  notice: string;
}
