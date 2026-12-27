import { describe, expect, it } from 'vitest';

import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';

const webhookEvents = new InMemoryWebhookEventRegistry();
for (const handler of new ObjectivesHarness().module.webhookHandlers) {
  webhookEvents.register(handler);
}

class Events {
  static handled(event: string, action: string | null) {
    return (
      webhookEvents.handlersFor({ provider: 'github', event, action }).length >
      0
    );
  }
}

describe('ObjectivesModule webhook handlers', () => {
  it.each([
    ['issues', 'closed'],
    ['issues', 'reopened'],
    ['issues', 'edited'],
    ['issues', 'assigned'],
    ['issues', 'unassigned'],
    ['issues', 'opened'],
    ['issues', 'deleted'],
    ['issues', 'transferred'],
    ['issues', 'labeled'],
    ['issues', 'unlabeled'],
    ['sub_issues', 'sub_issue_added'],
    ['sub_issues', 'sub_issue_removed'],
    ['sub_issues', 'parent_issue_added'],
    ['sub_issues', 'parent_issue_removed'],
    ['issue_dependencies', 'blocked_by_added'],
    ['issue_dependencies', 'blocked_by_removed'],
    ['issue_dependencies', 'blocking_added'],
    ['issue_dependencies', 'blocking_removed'],
    ['projects_v2_item', 'created'],
    ['projects_v2_item', 'edited'],
    ['projects_v2_item', 'deleted'],
    ['projects_v2_item', 'archived'],
    ['projects_v2_item', 'restored'],
    ['projects_v2_item', 'converted'],
    ['projects_v2_item', 'reordered'],
  ])('refreshes objectives on %s %s', (event, action) => {
    expect(Events.handled(event, action)).toBe(true);
  });

  it.each([
    ['issues', 'milestoned'],
    ['pull_request', 'closed'],
    ['push', null],
  ])('leaves %s %s alone', (event, action) => {
    expect(Events.handled(event, action)).toBe(false);
  });
});
