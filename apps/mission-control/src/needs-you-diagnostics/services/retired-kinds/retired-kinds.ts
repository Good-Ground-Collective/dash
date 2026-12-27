import type { RetiredKind } from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';

/** How many of each kind Needs you no longer raises were read over the window. */
export interface RetiredKindCounts {
  reviewRequests: number;
  failingOwnPullRequests: number;
  lostAgents: number;
  jiraDue: number;
  orphanedObjectives: number;
}

const retiredReason = 'Not a Needs you kind since #480';

/** The kinds that used to be in Needs you, each with a count and where it lives now. */
export class RetiredKinds {
  static of(counts: RetiredKindCounts): RetiredKind[] {
    return [
      {
        kind: 'review_requests',
        label: 'Review requests',
        count: counts.reviewRequests,
        reason: retiredReason,
        link: { label: 'GitHub page', href: '/github' },
      },
      {
        kind: 'failing_checks',
        label: 'Failing checks on your pull requests',
        count: counts.failingOwnPullRequests,
        reason: retiredReason,
        link: { label: 'GitHub page', href: '/github' },
      },
      {
        kind: 'lost_agents',
        label: 'Lost agents',
        count: counts.lostAgents,
        reason: retiredReason,
        link: { label: 'Agents page', href: '/agents' },
      },
      {
        kind: 'jira_due',
        label: 'Jira due dates',
        count: counts.jiraDue,
        reason: `${retiredReason}, and Dash no longer reads Jira due dates`,
        link: { label: 'Jira settings', href: '/settings/integrations/jira' },
      },
      {
        kind: 'orphaned_objectives',
        label: 'Orphaned objectives',
        count: counts.orphanedObjectives,
        reason: retiredReason,
        link: { label: 'Objectives page', href: '/objectives' },
      },
    ];
  }
}
