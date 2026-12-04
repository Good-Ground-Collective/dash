import { randomUUID } from 'node:crypto';

import type {
  TicketLinkRule,
  TicketLinkRuleDraft,
} from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';
import type { TicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';

/** Each connection's ticket link rules in memory. */
export class InMemoryTicketLinkRules implements TicketLinkRuleRepository {
  private readonly rules = new Map<string, TicketLinkRule[]>();

  async listFor(props: { connectionId: string }): Promise<TicketLinkRule[]> {
    return [...(this.rules.get(props.connectionId) ?? [])];
  }

  async add(
    props: { connectionId: string } & TicketLinkRuleDraft,
  ): Promise<TicketLinkRule | null> {
    const existing = this.rules.get(props.connectionId) ?? [];
    if (
      existing.some(
        (rule) => rule.prefix.toLowerCase() === props.prefix.toLowerCase(),
      )
    ) {
      return null;
    }
    const rule = {
      id: randomUUID(),
      prefix: props.prefix,
      urlTemplate: props.urlTemplate,
    };
    this.rules.set(props.connectionId, [...existing, rule]);
    return rule;
  }

  async remove(props: {
    connectionId: string;
    ruleId: string;
  }): Promise<boolean> {
    const existing = this.rules.get(props.connectionId) ?? [];
    const kept = existing.filter((rule) => rule.id !== props.ruleId);
    this.rules.set(props.connectionId, kept);
    return kept.length < existing.length;
  }
}
