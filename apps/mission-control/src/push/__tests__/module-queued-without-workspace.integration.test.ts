import { randomUUID } from 'node:crypto';

import { DBOS, DBOSClient } from '@dbos-inc/dbos-sdk';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { NeedsYouNotifications } from '#src/push/services/needs-you-notifications/needs-you-notifications.ts';
import { NeedsYouEvents } from '#src/push/__tests__/support/needs-you-events.ts';
import { PushDeliveryFixture } from '#src/push/__tests__/support/push-delivery-fixture.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const database = 'dash_test_push_queued_without_workspace';
const fixture = new PushDeliveryFixture();
const laptop = 'https://fcm.googleapis.com/fcm/send/send/laptop';

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({ databaseUrl, database });
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
  }
});

afterAll(async () => {
  await fixture.stop();
});

describe.skipIf(databaseUrl === null)(
  'A push queued before pushes named a workspace',
  () => {
    it('is sent, without a membership step', async () => {
      const url = new URL(databaseUrl ?? '');
      url.pathname = `/${database}`;
      const client = await DBOSClient.create({
        systemDatabaseUrl: url.toString(),
      });
      const workflowID = randomUUID();
      try {
        const queued = await client.enqueue(
          {
            workflowName: 'pushDeliver',
            queueName: 'push-delivery',
            workflowID,
          },
          fixture.owner,
          NeedsYouNotifications.from({
            data: NeedsYouEvents.needsInput(),
            webOrigin: 'https://dash.example.com',
            workspaceId: foundingWorkspaceId,
          }),
        );
        await queued.getResult();
      } finally {
        await client.destroy();
      }

      const steps = await DBOS.listWorkflowSteps(workflowID);
      expect(steps?.map(({ name }) => name)).toEqual([
        'pushSubscriptions',
        'pushSend',
      ]);
      expect(fixture.sender.endpointsPushed()).toEqual([laptop]);
    });
  },
);
