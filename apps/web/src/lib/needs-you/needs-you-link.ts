import { AgentSessionLink } from '#lib/agents/agent-session-link.ts';
import { MentionWording } from '#lib/mentions/mention-wording.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';

/** Where a Needs you row sends the person: an agent's session, an orphaned objective on the objectives panel, a Jira issue on its Jira site, a failing run on GitHub, a mention on the provider it was written on, or an artifact on its own page. */
export class NeedsYouLink {
  static href(item: NeedsYouItem): string {
    if (item.kind === 'orphaned_objective') {
      return `/#orphan-${encodeURIComponent(item.objective.nodeId)}`;
    }
    if (item.kind === 'jira_due_issue') {
      return item.issue.url;
    }
    if (item.kind === 'major_break') {
      return item.workflow.runUrl;
    }
    if (item.kind === 'mention') {
      return item.mention.url;
    }
    if (item.kind === 'artifact_to_look_at') {
      return `/artifacts/${encodeURIComponent(item.artifactId)}`;
    }
    return AgentSessionLink.href(item);
  }

  static label(item: NeedsYouItem): string {
    if (item.kind === 'orphaned_objective') return 'Go to objective';
    if (item.kind === 'jira_due_issue') return 'Open in Jira';
    if (item.kind === 'major_break') {
      return `Open run #${String(item.workflow.runNumber)} on ${item.workflow.branch}`;
    }
    if (item.kind === 'mention') {
      return MentionWording.link(item.mention.provider);
    }
    if (item.kind === 'artifact_to_look_at') return 'Open artifact';
    return 'Go to session';
  }

  /** A Jira issue, a failing run or a mention lives on another site, so its link opens in a new tab. */
  static external(item: NeedsYouItem): boolean {
    return (
      item.kind === 'jira_due_issue' ||
      item.kind === 'major_break' ||
      item.kind === 'mention'
    );
  }
}
