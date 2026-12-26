import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LiveHarness,
  markerFrame,
} from '#src/live/__tests__/support/live-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ada = 'ada@example.com';
let served: LiveHarness | undefined;

afterEach(async () => {
  await served?.app.close();
  served = undefined;
});

describe('EventsRoutes person events of a workspace', () => {
  it.each(['needs-you.opened', 'needs-you.resolved', 'question.closed'])(
    'writes %s only while its person is a member of the workspace it names',
    async (type) => {
      served = await LiveHarness.start();
      const userId = served.accounts.personIdOf({ email: ada });
      await served.moveAdaToNewWorkspace();
      const reader = await served.watch(served.cookie);
      const publish = (id: string) =>
        served?.liveEvents.publish({
          type,
          audience: {
            kind: 'person',
            userId,
            workspaceId: foundingWorkspaceId,
          },
          data: { id },
        });
      const marker = () =>
        served?.liveEvents.publish({
          type: 'briefing.ready',
          audience: { kind: 'person', userId },
          data: { id: 'marker' },
        });

      publish('member');
      marker();
      const asMember = await LiveHarness.readThrough(reader, 'marker');
      served.accounts.workspaces.removeMember({
        userId,
        workspaceId: foundingWorkspaceId,
      });
      publish('gone');
      marker();
      const asLeaver = await LiveHarness.readThrough(reader, 'marker');
      await reader.cancel();

      expect(asMember).toBe(
        `event: ${type}\ndata: {"id":"member"}\n\n${markerFrame}`,
      );
      expect(asLeaver).toBe(markerFrame);
    },
  );

  it('ends the stream, delivering nothing, when the membership can’t be read', async () => {
    served = await LiveHarness.start();
    const userId = served.accounts.personIdOf({ email: ada });
    const reader = await served.watch(served.cookie);
    vi.spyOn(served.accounts.workspaces, 'membership').mockRejectedValue(
      new Error('The database is away'),
    );

    served.liveEvents.publish({
      type: 'needs-you.opened',
      audience: { kind: 'person', userId, workspaceId: foundingWorkspaceId },
      data: { id: 'unread' },
    });

    expect((await reader.read()).done).toBe(true);
  });
});
