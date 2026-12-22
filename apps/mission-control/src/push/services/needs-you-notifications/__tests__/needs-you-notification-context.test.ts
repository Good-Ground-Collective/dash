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

class Context {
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

    const context = Context.of(
      NeedsYouEvents.permissionAsk({ questionId, item }),
    );

    expect(context).toMatchObject({
      category: 'PERMISSION_ASK',
      itemId: item.id,
      questionId,
      kind: 'needs_input',
      collapseId: questionId,
      threadId: `${reporterId}:session-1`,
      expiresAt: '2026-11-27T09:45:00.000Z',
    });
    expect(context).not.toHaveProperty('answer');
  });

  it('carries no expiry when the permission has none', () => {
    const context = Context.of(
      NeedsYouEvents.asking({
        asks: [
          {
            questionId: crypto.randomUUID(),
            permission: { tool: 'Bash', command: 'ls' },
          },
        ],
      }),
    );

    expect(context.category).toBe('PERMISSION_ASK');
    expect(context).not.toHaveProperty('expiresAt');
  });
});

describe('NeedsYouNotificationContext for a question, enriched', () => {
  it('offers the options of one single-select question as answers', () => {
    const questionId = crypto.randomUUID();
    const item = NeedsYouEvents.item();

    const context = Context.of(
      NeedsYouEvents.asking({
        item,
        asks: [
          {
            questionId,
            questions: [Context.question({ multiSelect: false })],
          },
        ],
      }),
    );

    expect(context).toMatchObject({
      category: 'QUESTION_SINGLE_SELECT',
      answer: { questionId, options: ['Postgres', 'SQLite'] },
      collapseId: item.id,
      questionId,
    });
  });

  it('is a plain Needs you notification for a multi-select question', () => {
    const context = Context.of(
      Context.asking({
        questions: [Context.question({ multiSelect: true })],
      }),
    );

    expect(context.category).toBe('NEEDS_YOU');
    expect(context).not.toHaveProperty('answer');
  });

  it('is a plain Needs you notification for several questions', () => {
    const context = Context.of(
      Context.asking({
        questions: [
          Context.question({ multiSelect: false }),
          Context.question({ multiSelect: false }),
        ],
      }),
    );

    expect(context.category).toBe('NEEDS_YOU');
    expect(context).not.toHaveProperty('answer');
  });

  it('still reads as a permission ask when an older ask is a single-select question', () => {
    const context = Context.of(
      NeedsYouEvents.asking({
        asks: [
          NeedsYouEvents.permissionAskOf({}),
          {
            questionId: crypto.randomUUID(),
            questions: [Context.question({ multiSelect: false })],
          },
        ],
      }),
    );

    expect(context.category).toBe('PERMISSION_ASK');
    expect(context).not.toHaveProperty('answer');
  });
});

describe('NeedsYouNotificationContext ids and threads', () => {
  it('threads on the kind when the session is unknown', () => {
    const context = Context.of({ id: 'x', kind: 'needs_input' });

    expect(context.threadId).toBe('needs_input');
  });

  it('leaves out a collapse id that is over 64 bytes', () => {
    const context = Context.of(
      NeedsYouEvents.needsInput({ id: 'x'.repeat(65) }),
    );

    expect(context).not.toHaveProperty('collapseId');
    expect(context.itemId).toBe('x'.repeat(65));
  });

  it('adds only the category for data that says nothing', () => {
    expect(Context.of(null)).toMatchObject({ category: 'NEEDS_YOU' });
    expect(Context.of(null)).not.toHaveProperty('itemId');
  });
});
