import { describe, expect, it } from 'vitest';

import {
  type EventData,
  NeedsYouEvents,
  reporterId,
} from '#src/push/__tests__/support/needs-you-events.ts';
import {
  notificationBodyLimit,
  notificationTitleLimit,
} from '#src/push/definitions/push-limits/push-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { NeedsYouNotifications } from '#src/push/services/needs-you-notifications/needs-you-notifications.ts';
import { ApnsPayload } from '#src/push/services/push-sender/apns-payload.ts';
import { WebPushPayload } from '#src/push/services/push-sender/web-push-payload.ts';

const webOrigin = 'https://dash.example.com';

class Worded {
  static of(data: EventData) {
    return NeedsYouNotifications.from({
      data,
      webOrigin,
      workspaceId: foundingWorkspaceId,
    });
  }
}

describe('NeedsYouNotifications for a permission ask', () => {
  it('reads "<agent> wants to run <tool>" over the command', () => {
    const questionId = crypto.randomUUID();
    const item = { id: crypto.randomUUID() };
    const notification = Worded.of(
      NeedsYouEvents.permissionAsk({ questionId, command: 'pnpm test', item }),
    );

    expect(notification).toEqual({
      title: 'Studio Mac wants to run Bash',
      body: 'pnpm test',
      url: `https://dash.example.com/agents?reportedBy=${reporterId}&session=session-1&needsYou=open&permissionAsk=${questionId}&workspace=${foundingWorkspaceId}`,
      category: 'PERMISSION_ASK',
      itemId: item.id,
      questionId,
      kind: 'needs_input',
      threadId: `${reporterId}:session-1`,
      collapseId: questionId,
      expiresAt: '2026-11-27T09:45:00.000Z',
    });
  });

  it('names the subagent that asked', () => {
    const notification = Worded.of(
      NeedsYouEvents.permissionAsk({ item: { agentId: 'code-reviewer' } }),
    );

    expect(notification.title).toBe('code-reviewer wants to run Bash');
  });

  it('collapses a multi-line command and cuts it to the body limit', () => {
    const notification = Worded.of(
      NeedsYouEvents.permissionAsk({
        command: `pnpm test\n  --filter web ${'x'.repeat(500)}`,
      }),
    );

    expect(notification.body.startsWith('pnpm test --filter web x')).toBe(true);
    expect(Array.from(notification.body)).toHaveLength(notificationBodyLimit);
    expect(notification.body.endsWith('…')).toBe(true);
  });

  it('cuts a long title to the title limit', () => {
    const notification = Worded.of(
      NeedsYouEvents.permissionAsk({ tool: 'T'.repeat(200) }),
    );

    expect(Array.from(notification.title)).toHaveLength(notificationTitleLimit);
  });

  it('words a plain question as before when the newest ask is not a permission ask', () => {
    const notification = Worded.of(
      NeedsYouEvents.asking({ asks: [{ questionId: crypto.randomUUID() }] }),
    );

    expect(notification.title).toBe('Studio Mac');
    expect(notification.url).not.toContain('permissionAsk');
  });
});

describe('NeedsYouNotifications url for a permission ask', () => {
  it('opens the stack on the ask a push is sent for, not the newest', () => {
    const older = crypto.randomUUID();
    const newer = crypto.randomUUID();
    const notification = NeedsYouNotifications.from({
      data: NeedsYouEvents.asking({
        asks: [
          NeedsYouEvents.permissionAskOf({ questionId: newer }),
          NeedsYouEvents.permissionAskOf({ questionId: older }),
        ],
      }),
      webOrigin,
      workspaceId: foundingWorkspaceId,
      ask: {
        questionId: older,
        tool: 'Bash',
        command: 'pnpm test',
        expiresAt: null,
      },
    });

    expect(new URL(notification.url).searchParams.get('permissionAsk')).toBe(
      older,
    );
  });

  it('keeps the workspace in what a browser and an iPhone are sent', () => {
    const notification = Worded.of(NeedsYouEvents.permissionAsk({}));
    const { url } = notification;

    expect(new URL(url).searchParams.get('workspace')).toBe(
      foundingWorkspaceId,
    );
    expect(JSON.parse(WebPushPayload.of(notification))).toMatchObject({ url });
    expect(ApnsPayload.optionsOf(notification).data).toMatchObject({ url });
  });

  it('opens Home on the ask when the item has no session to name', () => {
    const questionId = crypto.randomUUID();
    const notification = Worded.of(
      NeedsYouEvents.permissionAsk({
        questionId,
        item: { reportedBy: '', sessionId: '' },
      }),
    );

    expect(notification.url).toBe(
      `https://dash.example.com/?needsYou=open&permissionAsk=${questionId}&workspace=${foundingWorkspaceId}`,
    );
  });
});
