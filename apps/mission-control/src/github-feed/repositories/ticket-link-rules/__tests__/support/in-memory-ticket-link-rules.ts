import { randomUUID } from 'node:crypto';

import type { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import type {
  TicketLinkRule,
  TicketLinkRuleDraft,
} from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';
import type { TicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';

/** Each connection's ticket link rules in memory. The connections and who made them are the ones `records` holds. */
export class InMemoryTicketLinkRules implements TicketLinkRuleRepository {
  private readonly records: InMemoryGithubRecords;
  private readonly rules = new Map<string, TicketLinkRule[]>();

  constructor(props: { records: InMemoryGithubRecords }) {
    this.records = props.records;
  }

  async listFor(props: { connectionId: string }): Promise<TicketLinkRule[]> {
    return [...(this.rules.get(props.connectionId) ?? [])];
  }

  async add(
    props: { connectionId: string } & TicketLinkRuleDraft,
  ): Promise<TicketLinkRule | null> {
    const existing = this.rules.get(props.connectionId) ?? [];
    if (existing.some((rule) => rule.prefix === props.prefix)) {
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

  async madeBy(props: {
    connectionId: string;
    userId: string;
  }): Promise<boolean> {
    return this.records.targets.some(
      (target) =>
        target.connectionId === props.connectionId &&
        target.connectedBy === props.userId,
    );
  }
}
