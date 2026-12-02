import { InMemoryIntegrationRegistry } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { MentionsModule } from '#src/mentions/module.ts';

const webhookEvents = new InMemoryWebhookEventRegistry();

new MentionsModule({
  registry: new InMemoryIntegrationRegistry({ integrations: [] }),
  githubVault: null,
  jiraVault: null,
  mentions: {
    store: async () => 0,
    forget: async () => [],
    holders: async () => [],
    forUser: async () => [],
  },
  targets: {
    targets: async () => [],
    recordSuccess: async () => undefined,
    recordFailure: async () => undefined,
    recordSkip: async () => undefined,
  },
  pauses: { pausedUntil: async () => null, pause: async () => undefined },
  payloads: { payload: async () => null },
  people: {
    githubPeople: async () => [],
    githubPeopleOf: async () => [],
  },
  connections: { connectionIdsFor: async () => new Map() },
  webhookEvents,
});

class Events {
  static handled(event: string, action: string | null) {
    return (
      webhookEvents.handlersFor({ provider: 'github', event, action }).length >
      0
    );
  }
}

describe('MentionsModule webhook events', () => {
  it.each([
    ['issue_comment', 'created'],
    ['issue_comment', 'edited'],
    ['pull_request_review_comment', 'created'],
    ['pull_request_review', 'submitted'],
    ['issues', 'opened'],
    ['pull_request', 'opened'],
    ['pull_request', 'review_requested'],
  ])('collects mentions from %s %s', (event, action) => {
    expect(Events.handled(event, action)).toBe(true);
  });

  it.each([
    ['issue_comment', 'deleted'],
    ['issues', 'labeled'],
    ['pull_request', 'synchronize'],
    ['push', null],
  ])('leaves %s %s alone', (event, action) => {
    expect(Events.handled(event, action)).toBe(false);
  });
});
