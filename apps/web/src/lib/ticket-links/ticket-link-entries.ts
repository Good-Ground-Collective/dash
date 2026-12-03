import type { GithubFeedConnection } from '#lib/api/github-feed-contracts.ts';
import type { TicketLinkRule } from '#lib/api/ticket-links/ticket-links-contracts.ts';

const numberPlaceholder = '<num>';
const sampleTicketNumber = '1234';
const prefixPattern = /^[A-Za-z0-9_-]+$/u;

export interface TicketLinkDraft {
  prefix: string;
  urlTemplate: string;
}

/** What is wrong with each field of a draft rule, or `null` for a field that is fine. */
export interface TicketLinkDraftProblems {
  prefix: string | null;
  urlTemplate: string | null;
}

/** How Settings words and checks a connection's ticket link rules. Mission Control has the last word on what a rule may be. */
export class TicketLinkEntries {
  /** The problems a draft has before it is sent, in the words Settings shows beside each field. */
  static problems(props: {
    draft: TicketLinkDraft;
    existing: readonly TicketLinkRule[];
  }): TicketLinkDraftProblems {
    return {
      prefix: TicketLinkEntries.prefixProblem(props),
      urlTemplate: TicketLinkEntries.templateProblem(props.draft.urlTemplate),
    };
  }

  /** A ticket key and the address it opens, as the prefix, a sample number, an arrow and the address built from it, or `null` while the draft has a problem. */
  static preview(draft: TicketLinkDraft): string | null {
    const prefix = draft.prefix.trim();
    const template = draft.urlTemplate.trim();
    const problems = TicketLinkEntries.problems({
      draft: { prefix, urlTemplate: template },
      existing: [],
    });
    if (problems.prefix !== null || problems.urlTemplate !== null) {
      return null;
    }
    return `${prefix}${sampleTicketNumber} → ${template.replace(numberPlaceholder, sampleTicketNumber)}`;
  }

  /** How the connection was made: the GitHub App installed on an organisation or account, or a person's own token. */
  static kindLabel(kind: GithubFeedConnection['kind']): string {
    return kind === 'owned' ? 'GitHub App' : 'Guest token';
  }

  /** What to tell the person when a change failed, given the status and code Mission Control refused with, or `null` status when it did not answer. */
  static failure(props: {
    status: number | null;
    code: string | null;
  }): string {
    if (props.code === 'TICKET_LINK_PREFIX_TAKEN') {
      return 'This connection already has a ticket link for that prefix.';
    }
    if (props.status === 400) {
      return 'Mission Control refused that rule. Check the prefix and that the address starts with https:// and has <num> once.';
    }
    if (props.status === 404) {
      return 'This connection or ticket link is no longer there. Reload the page.';
    }
    return 'Ticket links could not be saved. Try again in a moment.';
  }

  /** The line under a connection's list, saying what the rules do. */
  static summary(count: number): string {
    return count === 0
      ? 'No ticket links yet, so ticket keys on this connection’s pull requests are not linked.'
      : 'A ticket key that starts with one of these prefixes opens the address built from its template.';
  }

  private static prefixProblem(props: {
    draft: TicketLinkDraft;
    existing: readonly TicketLinkRule[];
  }): string | null {
    const prefix = props.draft.prefix.trim();
    if (prefix === '') {
      return 'Enter the prefix tickets start with, such as ABC-.';
    }
    if (!prefixPattern.test(prefix)) {
      return 'A prefix may only contain letters, digits, hyphens and underscores.';
    }
    if (prefix.length > 40) {
      return 'A prefix can be up to 40 characters.';
    }
    if (props.existing.some((rule) => rule.prefix === prefix)) {
      return `${prefix} already has a ticket link on this connection.`;
    }
    return null;
  }

  private static templateProblem(urlTemplate: string): string | null {
    const template = urlTemplate.trim();
    if (template === '') {
      return `Enter the address of a ticket, with ${numberPlaceholder} where its number goes.`;
    }
    if (!template.startsWith('https://')) {
      return 'The address must start with https://.';
    }
    if (template.split(numberPlaceholder).length !== 2) {
      return `The address must contain ${numberPlaceholder} exactly once.`;
    }
    if (
      !/^https:\/\/[^/?#]+[/?#]/u.test(
        template.split(numberPlaceholder)[0] ?? '',
      )
    ) {
      return `The ${numberPlaceholder} must come after the host, in the path or query.`;
    }
    if (template.length > 500) {
      return 'An address can be up to 500 characters.';
    }
    if (!URL.canParse(template.replace(numberPlaceholder, '1'))) {
      return 'That is not a valid web address.';
    }
    return null;
  }
}
