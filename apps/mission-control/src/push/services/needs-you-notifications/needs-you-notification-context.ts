import type { NeedsYouOpenedData } from '#src/push/contracts/needs-you-opened-data.ts';
import type { PermissionNotificationAsk } from '#src/push/contracts/permission-notification-ask.ts';
import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { collapseIdByteLimit } from '#src/push/definitions/push-limits/push-limits.ts';

/** The context of a Needs you notification for the iPhone app, kept apart from its wording: the item, the question, the category that picks its buttons, the session thread, the collapse id, the expiry and the answer buttons. */
export class NeedsYouNotificationContext {
  /** What the notification is about, for the iPhone app: the item, the question, the category that picks its buttons, the session thread, the collapse id and the expiry. Each is left out when the event does not say. */
  static of(props: {
    item: NeedsYouOpenedData | null;
    permission: PermissionNotificationAsk | null;
  }): Partial<PushNotification> {
    const { item, permission } = props;
    const newest = item?.asks?.[0];
    const questionId =
      permission?.questionId ?? newest?.questionId ?? undefined;
    const threadId =
      item?.reportedBy && item.sessionId
        ? `${item.reportedBy}:${item.sessionId}`
        : (item?.kind ?? undefined);
    const collapseId = permission?.questionId ?? item?.id ?? undefined;
    const expiresAt = NeedsYouNotificationContext.isoOf(permission?.expiresAt);
    const answer =
      permission === null
        ? NeedsYouNotificationContext.answerOf(newest)
        : undefined;

    let category: NonNullable<PushNotification['category']> = 'NEEDS_YOU';
    if (permission !== null) {
      category = 'PERMISSION_ASK';
    } else if (answer !== undefined) {
      category = 'QUESTION_SINGLE_SELECT';
    }

    const enriched: Partial<PushNotification> = { category };
    if (item?.id) {
      enriched.itemId = item.id;
    }
    if (questionId) {
      enriched.questionId = questionId;
    }
    if (item?.kind) {
      enriched.kind = item.kind;
    }
    if (threadId) {
      enriched.threadId = threadId;
    }
    if (
      collapseId &&
      Buffer.byteLength(collapseId, 'utf8') <= collapseIdByteLimit
    ) {
      enriched.collapseId = collapseId;
    }
    if (expiresAt !== undefined) {
      enriched.expiresAt = expiresAt;
    }
    if (answer !== undefined) {
      enriched.answer = answer;
    }
    return enriched;
  }

  /** The answer buttons of an ask that puts exactly one single-select question with options, or undefined for any other ask. */
  private static answerOf(
    ask: NonNullable<NeedsYouOpenedData['asks']>[number] | undefined,
  ): PushNotification['answer'] {
    const [only, ...others] = ask?.questions ?? [];
    const options = (only?.options ?? []).map(({ label }) => label);
    if (
      !ask?.questionId ||
      only === undefined ||
      others.length > 0 ||
      only.multiSelect !== false ||
      options.length === 0
    ) {
      return undefined;
    }
    return { questionId: ask.questionId, options };
  }

  /** The instant as an ISO string, or undefined when there is none or it is not a date. */
  private static isoOf(value: string | null | undefined): string | undefined {
    const time = value ? Date.parse(value) : Number.NaN;
    return Number.isNaN(time) ? undefined : new Date(time).toISOString();
  }
}
