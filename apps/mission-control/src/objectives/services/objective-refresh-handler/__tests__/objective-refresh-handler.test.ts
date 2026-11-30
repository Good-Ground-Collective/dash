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
    ['sub_issues', 'sub_issue_added'],
    ['sub_issues', 'sub_issue_removed'],
    ['sub_issues', 'parent_issue_added'],
    ['sub_issues', 'parent_issue_removed'],
  ])('refreshes objectives on %s %s', (event, action) => {
    expect(Events.handled(event, action)).toBe(true);
  });

  it.each([
    ['issues', 'labeled'],
    ['issues', 'milestoned'],
    ['pull_request', 'closed'],
    ['push', null],
  ])('leaves %s %s alone', (event, action) => {
    expect(Events.handled(event, action)).toBe(false);
  });
});
