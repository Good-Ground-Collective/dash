import { describe, expect, it } from 'vitest';

import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { AcceptedPermissionsHandler } from '#src/github-feed/services/accepted-permissions-handler/accepted-permissions-handler.ts';
import { GithubFeedWebhookHandlers } from '#src/github-feed/services/github-feed-webhook-handlers/github-feed-webhook-handlers.ts';

const registry = new InMemoryWebhookEventRegistry();
for (const handler of GithubFeedWebhookHandlers.for({
  syncRequests: { request: async () => null },
  workflows: { syncConnection: async () => undefined },
  permissions: { forgetPermissions: () => undefined },
})) {
  registry.register(handler);
}

describe('GithubFeedWebhookHandlers for', () => {
  it('forgets permissions when an owner accepts new ones', () => {
    const handlers = registry.handlersFor({
      provider: 'github',
      event: 'installation',
      action: 'new_permissions_accepted',
    });

    expect(handlers).toEqual([expect.any(AcceptedPermissionsHandler)]);
  });
});
