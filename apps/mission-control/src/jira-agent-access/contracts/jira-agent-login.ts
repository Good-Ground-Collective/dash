import type {
  JiraAgentAccessKind,
  JiraAgentNoLoginReason,
} from '#src/jira-agent-access/contracts/jira-agent-access.ts';

/** An agent's login on one Jira site, for reading and writing Jira and for nothing else. */
export interface JiraAgentLogin {
  readonly source: JiraAgentAccessKind;
  readonly site: string;
  readonly cloudId: string;
  /** Where requests that carry the access token go. */
  readonly baseUrl: string;
  readonly accessToken: string;
  readonly expiresAt: Date;
}

export type JiraAgentLoginAnswer =
  | { readonly login: JiraAgentLogin }
  | { readonly login: null; readonly reason: JiraAgentNoLoginReason };
