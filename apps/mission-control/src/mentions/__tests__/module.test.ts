import { InMemoryIntegrationRegistry } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { InMemoryMentionVerdicts } from '#src/mentions/__tests__/support/classification/in-memory-mention-verdicts.ts';
import { InMemoryMentions } from '#src/mentions/__tests__/support/in-memory-mentions.ts';
import { RecordingMentionAttention } from '#src/mentions/__tests__/support/classification/recording-mention-attention.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { MentionsModule } from '#src/mentions/module.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

const webhookEvents = new InMemoryWebhookEventRegistry();
const mentions = new InMemoryMentions();

new MentionsModule({
  registry: new InMemoryIntegrationRegistry({ integrations: [] }),
  githubVault: null,
  jiraVault: null,
  mentions,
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
  connections: { connectionsForInstallations: async () => new Map() },
  webhookEvents,
  verdicts: new InMemoryMentionVerdicts({
    mentions,
    members: new InMemoryWorkspaces(),
  }),
  spend: {
    record: async () => undefined,
    spentSince: async () => 0,
    spentAcrossWorkspaces: async () => 0,
    deleteSpentBefore: async () => 0,
  },
  attention: new RecordingMentionAttention(),
  classifier: null,
  budget: null,
  ownerTimeZone: { zone: async () => 'UTC' },
  workspaceTimeZones: new FixedWorkspaceTimeZones({}),
  identity: { session: async () => null },
  workspaces: new InMemoryWorkspaces(),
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
