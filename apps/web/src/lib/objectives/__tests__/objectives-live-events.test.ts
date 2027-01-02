import { describe, expect, it } from 'vitest';
import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';

describe('ObjectivesLiveEvents.syncedFor', () => {
  it.each([
    { connection: 'its own', connectionId: 'github-orchard', accepted: true },
    { connection: 'another', connectionId: 'jira-orchard', accepted: false },
  ])(
    'answers $accepted for a synced event of $connection connection',
    ({ connectionId, accepted }) => {
      const { schema } = ObjectivesLiveEvents.syncedFor('github-orchard');

      expect(schema.safeParse({ connectionId }).success).toBe(accepted);
    },
  );
});
