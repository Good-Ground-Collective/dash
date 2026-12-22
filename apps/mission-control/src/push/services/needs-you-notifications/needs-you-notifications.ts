import { AskingLine } from '#src/platform/services/asking-line/asking-line.ts';
import {
  type NeedsYouOpenedData,
  needsYouOpenedDataSchema,
} from '#src/push/contracts/needs-you-opened-data.ts';
import { PermissionNotifications } from '#src/push/services/needs-you-notifications/permission-notifications.ts';
import type { PermissionNotificationAsk } from '#src/push/contracts/permission-notification-ask.ts';
import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import {
  collapseIdByteLimit,
  notificationBodyLimit,
  notificationTitleLimit,
} from '#src/push/definitions/push-limits/push-limits.ts';

const ellipsis = '…';

/**
 * Words a notification for a Needs you item that was just opened. The wording follows the
 * item's kind: a permission ask ("<agent> wants to run <tool>" over the trimmed command), a question an agent asked, a workflow failing on its default branch, or a mention that needs a reply. A kind this code does
 * not know still gets a plain notification, so a new kind reaches people before anyone
 * teaches this class about it.
 *
 * A question about artifacts carries the compact thumbnail of its first variant as the notification's image, which Chrome and Android show and other browsers ignore.
 *
 * Clicking one opens Dash with the Needs you panel showing, on the Agents page focused on the
 * item's session when it has one, else on Home.
 */
export class NeedsYouNotifications {
  /** The notification for the data of a `needs-you.opened` event; data of any shape gives one. With `ask`, it words that permission ask instead of the newest one. */
  static from(props: {
    data: unknown;
    webOrigin: string;
    ask?: PermissionNotificationAsk;
  }): PushNotification {
    const item = needsYouOpenedDataSchema.safeParse(props.data).data ?? null;
    const permission =
      item === null ? null : (props.ask ?? PermissionNotifications.askOf(item));
    const url = NeedsYouNotifications.urlFor({
      item,
      webOrigin: props.webOrigin,
      questionId: permission?.questionId,
    });

    return {
      ...NeedsYouNotifications.worded({ item, permission, url }),
      ...NeedsYouNotifications.enriched({ item, permission }),
    };
  }

  private static worded(props: {
    item: NeedsYouOpenedData | null;
    permission: PermissionNotificationAsk | null;
    url: string;
  }): PushNotification {
    const { item, permission, url } = props;
    if (item !== null && permission !== null) {
      return NeedsYouNotifications.permissionAsked({ item, permission, url });
    }
    if (item?.kind === 'needs_input') {
      const notification: PushNotification = {
        title: NeedsYouNotifications.agentName(item),
        body:
          NeedsYouNotifications.trimmed({
            text: AskingLine.of(item.question?.text ?? ''),
            limit: notificationBodyLimit,
          }) || 'Waiting for your input',
        url,
      };
      const image = NeedsYouNotifications.thumbnailOf(item);
      if (image !== null) {
        notification.image = image;
      }
      return notification;
    }
    if (item?.kind === 'major_break') {
      return {
        title: 'Workflow failing',
        body:
          NeedsYouNotifications.trimmed({
            text: [item.workflow?.repository, item.workflow?.name]
              .filter(Boolean)
              .join(' · '),
            limit: notificationBodyLimit,
          }) || 'A workflow is failing on its default branch',
        url,
      };
    }
    if (item?.kind === 'mention') {
      return NeedsYouNotifications.mentioned({ item, url });
    }
    return { title: 'Dash', body: 'Something needs you', url };
  }

  /** What the notification is about, for the iPhone app: the item, the question, the category that picks its buttons, the session thread, the collapse id and the expiry. Each is left out when the event does not say. */
  private static enriched(props: {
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
    const expiresAt = NeedsYouNotifications.isoOf(permission?.expiresAt);
    const answer =
      permission === null ? NeedsYouNotifications.answerOf(newest) : undefined;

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

  private static permissionAsked(props: {
    item: NeedsYouOpenedData;
    permission: PermissionNotificationAsk;
    url: string;
  }): PushNotification {
    return {
      title: NeedsYouNotifications.trimmed({
        text: PermissionNotifications.titleOf({
          agent: NeedsYouNotifications.agentName(props.item),
          permission: props.permission,
        }),
        limit: notificationTitleLimit,
      }),
      body: NeedsYouNotifications.trimmed({
        text: props.permission.command,
        limit: notificationBodyLimit,
      }),
      url: props.url,
    };
  }

  private static mentioned(props: {
    item: NeedsYouOpenedData;
    url: string;
  }): PushNotification {
    const { author, excerpt } = props.item.mention ?? {};
    return {
      title:
        NeedsYouNotifications.trimmed({
          text: author ? `Mentioned by ${author}` : '',
          limit: notificationTitleLimit,
        }) || 'You were mentioned',
      body:
        NeedsYouNotifications.trimmed({
          text: excerpt ?? '',
          limit: notificationBodyLimit,
        }) || 'A mention needs your attention',
      url: props.url,
    };
  }

  /** The compact thumbnail of the first variant of the first artifact a question on the item is about, or null when no question has one. */
  private static thumbnailOf(item: NeedsYouOpenedData): string | null {
    for (const ask of item.asks ?? []) {
      const variant = ask.artifacts?.[0]?.variants?.[0];
      if (variant !== undefined) {
        return variant.thumbnails?.compact ?? null;
      }
    }
    return null;
  }

  /** The page a click opens, with the Needs you panel requested by `needsYou=open`; the session's query names are the Agents page's own. A permission ask adds `permissionAsk`, which opens the question stack on that ask's card. */
  private static urlFor(props: {
    item: NeedsYouOpenedData | null;
    webOrigin: string;
    questionId: string | undefined;
  }): string {
    const { reportedBy, sessionId } = props.item ?? {};
    const query = new URLSearchParams(
      reportedBy && sessionId ? { reportedBy, session: sessionId } : {},
    );
    query.set('needsYou', 'open');

    if (props.questionId !== undefined) {
      query.set('permissionAsk', props.questionId);
    }

    const path = reportedBy && sessionId ? '/agents' : '/';
    return `${props.webOrigin}${path}?${query.toString()}`;
  }

  /** The subagent that asked, else the name the session reports as, cut to `notificationTitleLimit` characters. */
  private static agentName(item: NeedsYouOpenedData): string {
    return (
      NeedsYouNotifications.trimmed({
        text: item.agentId ?? '',
        limit: notificationTitleLimit,
      }) ||
      NeedsYouNotifications.trimmed({
        text: item.where?.reporterName ?? '',
        limit: notificationTitleLimit,
      }) ||
      'An agent'
    );
  }

  /** Collapses whitespace and cuts to `limit` characters on a character boundary. */
  private static trimmed(props: { text: string; limit: number }): string {
    const collapsed = props.text.replaceAll(/\s+/gu, ' ').trim();
    const characters = Array.from(collapsed);
    if (characters.length <= props.limit) {
      return collapsed;
    }
    return `${characters
      .slice(0, props.limit - ellipsis.length)
      .join('')
      .trimEnd()}${ellipsis}`;
  }
}
