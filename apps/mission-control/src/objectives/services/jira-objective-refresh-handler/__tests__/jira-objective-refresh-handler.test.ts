import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryJiraSiteWebhookRepository } from '#src/connections/__tests__/support/jira-webhooks/jira-webhook-support.ts';
import { webhookStepRetries } from '#src/connections/contracts/webhook-events.ts';
import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { JiraObjectiveRefreshHandler } from '#src/objectives/services/jira-objective-refresh-handler/jira-objective-refresh-handler.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const site = 'acme.atlassian.net';
const hookId = '00000000-0000-4000-8000-0000000000f1';

class RefreshedSite {
  readonly webhooks = new InMemoryJiraSiteWebhookRepository();
  readonly connectionIdsOfJiraSite = vi.fn(async (): Promise<string[]> => []);
  readonly requestRefresh = vi.fn(async (): Promise<void> => {});

  async deliver(deliveryId: string): Promise<void> {
    await this.webhooks.save({
      hookId,
      workspaceId: foundingWorkspaceId,
      site,
      sealedSecret: 'v1.sealed.for.test',
    });
    await new JiraObjectiveRefreshHandler({
      event: 'jira:issue_updated',
      webhooks: this.webhooks,
      reconcile: { connectionIdsOfJiraSite: this.connectionIdsOfJiraSite },
      workflows: { requestRefresh: this.requestRefresh },
    }).handle({
      provider: 'jira',
      deliveryId,
      event: 'jira:issue_updated',
      action: null,
      installationId: site,
      installationChange: null,
    });
  }
}

beforeEach(() => {
  vi.spyOn(DBOS, 'runStep').mockImplementation(async (step) => step());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('JiraObjectiveRefreshHandler', () => {
  it("asks for a refresh of each connection on the webhook's site in its workspace", async () => {
    const refreshed = new RefreshedSite();
    refreshed.connectionIdsOfJiraSite.mockResolvedValue(['ada', 'grace']);

    await refreshed.deliver(`${hookId}:delivery:1`);

    expect(refreshed.connectionIdsOfJiraSite).toHaveBeenCalledWith({
      site,
      workspaceId: foundingWorkspaceId,
    });
    expect(refreshed.requestRefresh.mock.calls).toEqual([
      [{ connectionId: 'ada' }],
      [{ connectionId: 'grace' }],
    ]);
    expect(DBOS.runStep).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining(webhookStepRetries),
    );
  });

  it('refreshes nothing for a site with no connections', async () => {
    const refreshed = new RefreshedSite();

    await refreshed.deliver(`${hookId}:delivery-2`);

    expect(refreshed.requestRefresh).not.toHaveBeenCalled();
  });

  it('refreshes nothing once the webhook that received the delivery is gone', async () => {
    const refreshed = new RefreshedSite();

    await refreshed.deliver('00000000-0000-4000-8000-0000000000f2:delivery-3');

    expect(refreshed.connectionIdsOfJiraSite).not.toHaveBeenCalled();
    expect(refreshed.requestRefresh).not.toHaveBeenCalled();
  });
});

describe('ObjectivesModule Jira webhook handlers', () => {
  const webhookEvents = new InMemoryWebhookEventRegistry();
  for (const handler of new ObjectivesHarness().module.webhookHandlers) {
    webhookEvents.register(handler);
  }

  it.each(['jira:issue_created', 'jira:issue_updated', 'jira:issue_deleted'])(
    'refreshes objectives on %s, which has no action',
    (event) => {
      expect(
        webhookEvents.handlersFor({ provider: 'jira', event, action: null }),
      ).toHaveLength(1);
    },
  );

  it('leaves jira:version_released alone', () => {
    expect(
      webhookEvents.handlersFor({
        provider: 'jira',
        event: 'jira:version_released',
        action: null,
      }),
    ).toEqual([]);
  });
});
