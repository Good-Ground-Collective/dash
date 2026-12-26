import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  LiveHarness,
  markerFrame,
} from '#src/live/__tests__/support/live-harness.ts';
import { QueuedTaskAndThread } from '#src/live/__tests__/support/queued-task-and-thread.ts';
import {
  taskTextDeltaEventType,
  taskThreadUpdatedEventType,
  taskTranscriptUpdatedEventType,
  taskUpdatedEventType,
} from '#src/tasks/contracts/task-live-events.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ada = 'ada@example.com';
const taskEventTypes = [
  taskUpdatedEventType,
  taskThreadUpdatedEventType,
  taskTranscriptUpdatedEventType,
  taskTextDeltaEventType,
];
let served: LiveHarness | undefined;

afterEach(async () => {
  vi.useRealTimers();
  await served?.app.close();
  served = undefined;
});

describe('EventsRoutes person events of a workspace', () => {
  it.each([
    'needs-you.opened',
    'needs-you.resolved',
    'question.closed',
    'briefing.progress',
  ])(
    'writes %s only to the stream opened in the workspace it names, and only while its person is a member there',
    async (type) => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      served = await LiveHarness.start();
      const userId = served.accounts.personIdOf({ email: ada });
      const reader = await served.watch(served.cookie);
      await served.moveAdaToNewWorkspace();
      const elsewhere = await served.watch(served.cookie);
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
      const whileElsewhere = await LiveHarness.readThrough(elsewhere, 'marker');
      served.accounts.workspaces.removeMember({
        userId,
        workspaceId: foundingWorkspaceId,
      });
      publish('gone');
      marker();
      const asLeaver = await LiveHarness.readThrough(reader, 'marker');
      await Promise.all([reader.cancel(), elsewhere.cancel()]);

      expect(whileElsewhere).toBe(markerFrame);
      expect(asMember).toBe(
        `event: ${type}\ndata: {"id":"member"}\n\n${markerFrame}`,
      );
      expect(asLeaver).toBe(markerFrame);
    },
  );
});

describe('EventsRoutes membership reads', () => {
  it('ends the stream when more waits on a slow membership read than it may buffer', async () => {
    served = await LiveHarness.start();
    const userId = served.accounts.personIdOf({ email: ada });
    const reader = await served.watch(served.cookie);
    vi.spyOn(served.accounts.workspaces, 'membership').mockReturnValue(
      new Promise(() => {}),
    );

    for (const id of ['first', 'second']) {
      served.liveEvents.publish({
        type: 'needs-you.opened',
        audience: { kind: 'person', userId, workspaceId: foundingWorkspaceId },
        data: { id, padding: 'x'.repeat(600 * 1024) },
      });
    }

    await expect(
      reader.read().then(
        ({ done }) => done,
        () => true,
      ),
    ).resolves.toBe(true);
  });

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

describe('EventsRoutes departures and tasks', () => {
  it('writes a leaver no task or chat event after the departure', async () => {
    served = await LiveHarness.start();
    const userId = served.accounts.personIdOf({ email: ada });
    const leaver = await served.watch(served.cookie);
    const colleague = await served.watch(served.colleagueCookie);
    const work = await QueuedTaskAndThread.queued();
    const updates = new PublishedTaskLiveUpdates(served);
    const tell = async (text: string) => {
      await updates.changed(work.task, work.thread);
      updates.transcriptUpdated({ task: work.task, seq: 1 });
      updates.textDelta({ task: work.task, text });
    };

    await tell('before');
    const whileAMember = await LiveHarness.readThrough(leaver, 'before');
    served.accounts.workspaces.removeMember({
      userId,
      workspaceId: foundingWorkspaceId,
    });
    await served.membershipChanges.departed({
      workspaceId: foundingWorkspaceId,
      userIds: [userId],
    });
    await tell('after');
    const ended = await leaver.read();
    const colleagueFrames = await LiveHarness.readThrough(colleague, 'after');
    await colleague.cancel();

    for (const type of taskEventTypes) {
      expect(whileAMember).toContain(`event: ${type}\n`);
      expect(colleagueFrames).toContain(`event: ${type}\n`);
    }
    expect(ended).toEqual({ done: true, value: undefined });
  });
});
