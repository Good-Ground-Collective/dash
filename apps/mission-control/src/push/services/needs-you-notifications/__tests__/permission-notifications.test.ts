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
import { NeedsYouNotifications } from '#src/push/services/needs-you-notifications/needs-you-notifications.ts';

const webOrigin = 'https://dash.example.com';

class Worded {
  static of(data: EventData) {
    return NeedsYouNotifications.from({ data, webOrigin });
  }
}

describe('NeedsYouNotifications for a permission ask', () => {
  it('reads "<agent> wants to run <tool>" over the command', () => {
    const notification = Worded.of(
      NeedsYouEvents.permissionAsk({ command: 'pnpm test' }),
    );

    expect(notification).toEqual({
      title: 'Studio Mac wants to run Bash',
      body: 'pnpm test',
      url: `https://dash.example.com/agents?reportedBy=${reporterId}&session=session-1&needsYou=open`,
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
  });
});
