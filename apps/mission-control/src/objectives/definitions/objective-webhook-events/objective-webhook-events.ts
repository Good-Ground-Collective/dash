/**
 * The provider webhook events that can change an initiative, epic or ticket, with the actions
 * that matter, or null where every action does. Anything else leaves objectives as they are
 * until the next scheduled read.
 */
export const objectiveWebhookEvents: readonly {
  provider: string;
  event: string;
  actions: readonly string[] | null;
}[] = [
  {
    provider: 'github',
    event: 'issues',
    actions: [
      'opened',
      'closed',
      'reopened',
      'edited',
      'assigned',
      'unassigned',
      'deleted',
      'transferred',
      'labeled',
      'unlabeled',
    ],
  },
  { provider: 'github', event: 'sub_issues', actions: null },
  { provider: 'github', event: 'issue_dependencies', actions: null },
  {
    provider: 'github',
    event: 'projects_v2_item',
    actions: [
      'created',
      'edited',
      'deleted',
      'archived',
      'restored',
      'converted',
      'reordered',
    ],
  },
];

/**
 * The Jira webhook events that can change an idea, epic or ticket. Each one reads every
 * connection on the delivery's site again, since a changed child ticket names none of the epics
 * or ideas a connection follows.
 */
export const jiraObjectiveWebhookEvents: readonly string[] = [
  'jira:issue_created',
  'jira:issue_updated',
  'jira:issue_deleted',
];
