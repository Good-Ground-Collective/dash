import {
  type MentionedTicket,
  maxMentionedTickets,
} from '#src/github-feed/contracts/pull-details/mentioned-ticket.ts';
import {
  type TicketLinkRule,
  ticketNumberPlaceholder,
} from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';
import type { TicketKeyMatcher } from '#src/github-feed/services/ticket-link-matcher/ticket-key-matcher.ts';

const fencedCode =
  /^ {0,3}(`{3,}(?![^\n]*`)|~{3,})[^\n]*\n(?:(?:[\s\S]*?\n)?? {0,3}\1[`~]*[ \t]*(?=\n|$)|[\s\S]*$)/gmu;
const inlineCode = /(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)/gu;

interface LinkableRule {
  rule: TicketLinkRule;
  host: string;
}

/**
 * Matches a rule's prefix followed by digits as a whole word, in any letter case, so `XABC-7`
 * and `ABC-7x` are not tickets. When prefixes overlap the longest wins. The title is read
 * before the description, and the description is read without its fenced and inline code.
 */
export class PrefixTicketKeyMatcher implements TicketKeyMatcher {
  match(props: {
    title: string;
    description: string;
    rules: readonly TicketLinkRule[];
  }): MentionedTicket[] {
    const linkable = PrefixTicketKeyMatcher.linkable(props.rules);
    if (linkable.size === 0) {
      return [];
    }

    const pattern = PrefixTicketKeyMatcher.patternFor([...linkable.keys()]);
    const texts = [
      props.title,
      PrefixTicketKeyMatcher.withoutCode(props.description),
    ];
    const found = new Map<string, MentionedTicket>();

    for (const text of texts) {
      for (const [key, prefix, digits] of PrefixTicketKeyMatcher.keysIn(
        text,
        pattern,
      )) {
        const lowerKey = key.toLowerCase();
        const target = linkable.get(prefix.toLowerCase());
        if (target !== undefined && !found.has(lowerKey)) {
          found.set(lowerKey, {
            key,
            url: target.rule.urlTemplate.replace(
              ticketNumberPlaceholder,
              digits,
            ),
            host: target.host,
          });
        }
      }
    }

    return [...found.values()].slice(0, maxMentionedTickets);
  }

  private static linkable(
    rules: readonly TicketLinkRule[],
  ): Map<string, LinkableRule> {
    const linkable = new Map<string, LinkableRule>();
    for (const rule of rules) {
      const address = URL.parse(
        rule.urlTemplate.replace(ticketNumberPlaceholder, '1'),
      );
      const host = address?.protocol === 'https:' ? address.host : undefined;
      const lowerPrefix = rule.prefix.toLowerCase();
      if (host !== undefined && host !== '' && !linkable.has(lowerPrefix)) {
        linkable.set(lowerPrefix, { rule, host });
      }
    }
    return linkable;
  }

  private static patternFor(lowerPrefixes: string[]): RegExp {
    const longestFirst = lowerPrefixes.toSorted(
      (left, right) => right.length - left.length,
    );
    const escaped = longestFirst.map((prefix) =>
      prefix.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`),
    );
    return new RegExp(
      String.raw`(?<![\p{L}\p{N}_])((?:${escaped.join('|')}))(\d+)(?![\p{L}\p{N}_])`,
      'giu',
    );
  }

  private static keysIn(
    text: string,
    pattern: RegExp,
  ): [key: string, prefix: string, digits: string][] {
    return [...text.matchAll(pattern)].map((found) => [
      found[0],
      found[1] ?? '',
      found[2] ?? '',
    ]);
  }

  private static withoutCode(markdown: string): string {
    return markdown
      .replaceAll('\r\n', '\n')
      .replaceAll(fencedCode, '\n')
      .replaceAll(inlineCode, ' ');
  }
}
