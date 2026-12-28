import { z } from 'zod';

import type {
  TicketLinkRuleDraft,
  TicketLinkRules,
} from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';
import type { GithubConnectionWorkspaces } from '#src/github-feed/repositories/connection-workspaces/github-connection-workspaces.ts';
import type { TicketLinkRuleRepository } from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';
import {
  TicketLinkConnectionUnknownError,
  TicketLinkPrefixTakenError,
  TicketLinkRuleNotFoundError,
} from '#src/github-feed/services/ticket-link-rule-lists/ticket-link-rule-list-errors.ts';

const listsPropsSchema = z.object({
  rules: z.custom<TicketLinkRuleRepository>(),
  connections: z.custom<GithubConnectionWorkspaces>(),
});

/** The ticket link rules of a workspace's GitHub connections. Any other connection is unknown. Every answer is the connection's whole list afterwards. */
export interface TicketLinkRuleLists {
  read(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<TicketLinkRules>;
  /** Refuses a prefix the connection already has a rule for. */
  add(
    props: { workspaceId: string; connectionId: string } & TicketLinkRuleDraft,
  ): Promise<TicketLinkRules>;
  /** Refuses a rule the connection does not have. */
  remove(props: {
    workspaceId: string;
    connectionId: string;
    ruleId: string;
  }): Promise<TicketLinkRules>;
}

export class WorkspaceTicketLinkRuleLists implements TicketLinkRuleLists {
  private readonly rules: TicketLinkRuleRepository;
  private readonly connections: GithubConnectionWorkspaces;

  constructor(props: z.input<typeof listsPropsSchema>) {
    const parsed = listsPropsSchema.parse(props);
    this.rules = parsed.rules;
    this.connections = parsed.connections;
  }

  async read(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<TicketLinkRules> {
    await this.requireInWorkspace(props);
    return this.listOf(props);
  }

  async add(
    props: { workspaceId: string; connectionId: string } & TicketLinkRuleDraft,
  ): Promise<TicketLinkRules> {
    await this.requireInWorkspace(props);
    const added = await this.rules.add({
      workspaceId: props.workspaceId,
      connectionId: props.connectionId,
      prefix: props.prefix,
      urlTemplate: props.urlTemplate,
    });
    if (added === null) {
      throw new TicketLinkPrefixTakenError({ prefix: props.prefix });
    }

    return this.listOf(props);
  }

  async remove(props: {
    workspaceId: string;
    connectionId: string;
    ruleId: string;
  }): Promise<TicketLinkRules> {
    await this.requireInWorkspace(props);
    const removed = await this.rules.remove({
      workspaceId: props.workspaceId,
      connectionId: props.connectionId,
      ruleId: props.ruleId,
    });
    if (!removed) {
      throw new TicketLinkRuleNotFoundError({ ruleId: props.ruleId });
    }

    return this.listOf(props);
  }

  private async listOf(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<TicketLinkRules> {
    return {
      rules: await this.rules.listFor({
        workspaceId: props.workspaceId,
        connectionId: props.connectionId,
      }),
    };
  }

  private async requireInWorkspace(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<void> {
    if (!(await this.connections.inWorkspace(props))) {
      throw new TicketLinkConnectionUnknownError({
        connectionId: props.connectionId,
      });
    }
  }
}
