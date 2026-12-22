import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  type EventData,
  NeedsYouEvents,
  reporterId,
} from '#src/push/__tests__/support/needs-you-events.ts';
import { needsYouOpenedDataSchema } from '#src/push/contracts/needs-you-opened-data.ts';
import { NeedsYouNotificationContext } from '#src/push/services/needs-you-notifications/needs-you-notification-context.ts';
import { PermissionNotifications } from '#src/push/services/needs-you-notifications/permission-notifications.ts';

class Enriched {
  static of(data: EventData) {
    const item = needsYouOpenedDataSchema.safeParse(data).data ?? null;
    return NeedsYouNotificationContext.of({
      item,
      permission: item === null ? null : PermissionNotifications.askOf(item),
    });
  }

  static asking(props: {
    questions: EventData[];
    questionId?: string;
  }): EventData {
    return NeedsYouEvents.asking({
      asks: [
        {
          questionId: props.questionId ?? crypto.randomUUID(),
          questions: props.questions,
        },
      ],
    });
  }

  static question(props: { multiSelect: boolean; labels?: string[] }) {
    return z.json().parse({
      question: 'Which database?',
      header: 'Database',
      multiSelect: props.multiSelect,
      options: (props.labels ?? ['Postgres', 'SQLite']).map((label) => ({
        label,
      })),
    });
  }
}

describe('NeedsYouNotificationContext for a permission ask, enriched', () => {
  it('collapses on the question, expires with the ask and names the session thread', () => {
    const questionId = crypto.randomUUID();
    const item = { id: crypto.randomUUID() };

    const notification = Enriched.of(
      NeedsYouEvents.permissionAsk({ questionId, item }),
    );

    expect(notification).toMatchObject({
      category: 'PERMISSION_ASK',
      itemId: item.id,
      questionId,
      kind: 'needs_input',
      collapseId: questionId,
      threadId: `${reporterId}:session-1`,
      expiresAt: '2026-11-27T09:45:00.000Z',
    });
    expect(notification).not.toHaveProperty('answer');
  });

  it('carries no expiry when the permission has none', () => {
    const notification = Enriched.of(
      NeedsYouEvents.asking({
        asks: [
          {
            questionId: crypto.randomUUID(),
            permission: { tool: 'Bash', command: 'ls' },
          },
        ],
      }),
    );

    expect(notification.category).toBe('PERMISSION_ASK');
    expect(notification).not.toHaveProperty('expiresAt');
  });
});

describe('NeedsYouNotificationContext for a question, enriched', () => {
  it('offers the options of one single-select question as answers', () => {
    const questionId = crypto.randomUUID();
    const item = NeedsYouEvents.item();

    const notification = Enriched.of(
      NeedsYouEvents.asking({
        item,
        asks: [
          {
            questionId,
            questions: [Enriched.question({ multiSelect: false })],
          },
        ],
      }),
    );

    expect(notification).toMatchObject({
      category: 'QUESTION_SINGLE_SELECT',
      answer: { questionId, options: ['Postgres', 'SQLite'] },
      collapseId: item.id,
      questionId,
    });
  });

  it('is a plain Needs you notification for a multi-select question', () => {
    const notification = Enriched.of(
      Enriched.asking({
        questions: [Enriched.question({ multiSelect: true })],
      }),
    );

    expect(notification.category).toBe('NEEDS_YOU');
    expect(notification).not.toHaveProperty('answer');
  });

  it('is a plain Needs you notification for several questions', () => {
    const notification = Enriched.of(
      Enriched.asking({
        questions: [
          Enriched.question({ multiSelect: false }),
          Enriched.question({ multiSelect: false }),
        ],
      }),
    );

    expect(notification.category).toBe('NEEDS_YOU');
    expect(notification).not.toHaveProperty('answer');
  });

  it('still reads as a permission ask when an older ask is a single-select question', () => {
    const notification = Enriched.of(
      NeedsYouEvents.asking({
        asks: [
          NeedsYouEvents.permissionAskOf({}),
          {
            questionId: crypto.randomUUID(),
            questions: [Enriched.question({ multiSelect: false })],
          },
        ],
      }),
    );

    expect(notification.category).toBe('PERMISSION_ASK');
    expect(notification).not.toHaveProperty('answer');
  });
});

describe('NeedsYouNotificationContext ids and threads', () => {
  it('threads on the kind when the session is unknown', () => {
    const notification = Enriched.of({ id: 'x', kind: 'needs_input' });

    expect(notification.threadId).toBe('needs_input');
  });

  it('leaves out a collapse id that is over 64 bytes', () => {
    const notification = Enriched.of(
      NeedsYouEvents.needsInput({ id: 'x'.repeat(65) }),
    );

    expect(notification).not.toHaveProperty('collapseId');
    expect(notification.itemId).toBe('x'.repeat(65));
  });

  it('adds only the category for data that says nothing', () => {
    expect(Enriched.of(null)).toMatchObject({ category: 'NEEDS_YOU' });
    expect(Enriched.of(null)).not.toHaveProperty('itemId');
  });
});
