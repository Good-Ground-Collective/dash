import type { MentionedTicket } from '#src/github-feed/contracts/pull-details/mentioned-ticket.ts';
import type { TicketLinkRule } from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';

/** Finds the tickets a pull request mentions, so a reviewer can open them from the pull request. */
export interface TicketKeyMatcher {
  /** The tickets a connection's rules link in the title and then the description, without repeats. Fenced and inline code are skipped in the description only; the title is read as written. At most five, title matches first. */
  match(props: {
    title: string;
    description: string;
    rules: readonly TicketLinkRule[];
  }): MentionedTicket[];
}
