import type { LinkedTicket } from '#src/github-feed/contracts/pull-details/linked-ticket.ts';
import type { TicketLinkRule } from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';

/** Finds the tickets a pull request mentions, so a reviewer can open them from the pull request. */
export interface TicketKeyMatcher {
  /** The tickets a connection's rules link in the title and then the description, without repeats and without anything written inside code. At most five, title matches first. */
  match(props: {
    title: string;
    description: string;
    rules: readonly TicketLinkRule[];
  }): LinkedTicket[];
}
