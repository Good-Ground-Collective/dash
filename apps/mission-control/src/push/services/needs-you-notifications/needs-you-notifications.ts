import {
  type NeedsYouOpenedData,
  needsYouOpenedDataSchema,
} from '#src/push/contracts/needs-you-opened-data.ts';
import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import {
  notificationBodyLimit,
  notificationTitleLimit,
} from '#src/push/definitions/push-limits/push-limits.ts';

const ellipsis = '…';

/**
 * Words a notification for a Needs you item that was just opened. The wording follows the
 * item's kind: a question an agent asked, a session that stopped responding, an objective
 * that needs a decision, a workflow failing on its default branch, or a mention that needs a reply. A kind this code does
 * not know still gets a plain notification, so a new kind reaches people before anyone
 * teaches this class about it.
 *
 * Clicking one opens Dash with the Needs you panel showing. The exception is a lost session,
 * which Needs you does not list: its link opens the Agents page alone, focused on the item's
 * session when it has one, else on Home.
 */
export class NeedsYouNotifications {
  /** The notification for the data of a `needs-you.opened` event; data of any shape gives one. */
  static from(props: { data: unknown; webOrigin: string }): PushNotification {
    const item = needsYouOpenedDataSchema.safeParse(props.data).data ?? null;
    const url = NeedsYouNotifications.urlFor({
      item,
      webOrigin: props.webOrigin,
    });

    if (item?.kind === 'needs_input') {
      return {
        title: NeedsYouNotifications.agentName(item),
        body:
          NeedsYouNotifications.trimmed({
            text: item.question?.text ?? '',
            limit: notificationBodyLimit,
          }) || 'Waiting for your input',
        url,
      };
    }
    if (item?.kind === 'stopped_responding') {
      return {
        title: NeedsYouNotifications.agentName(item),
        body: 'Stopped responding',
        url,
      };
    }
    if (item?.kind === 'orphaned_objective') {
      return {
        title: 'Objective needs a decision',
        body:
          NeedsYouNotifications.trimmed({
            text: item.objective?.title ?? '',
            limit: notificationBodyLimit,
          }) || 'An objective needs your attention',
        url,
      };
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

  /** The page a click opens, with the Needs you panel requested by `needsYou=open`; the session's query names are the Agents page's own. A session that stopped responding opens the Agents page without the panel, since Needs you does not list it. */
  private static urlFor(props: {
    item: NeedsYouOpenedData | null;
    webOrigin: string;
  }): string {
    const { reportedBy, sessionId, kind } = props.item ?? {};
    if (kind === 'orphaned_objective' || !reportedBy || !sessionId) {
      return `${props.webOrigin}/?needsYou=open`;
    }
    const query = new URLSearchParams({
      reportedBy,
      session: sessionId,
    });
    if (kind !== 'stopped_responding') {
      query.set('needsYou', 'open');
    }
    return `${props.webOrigin}/agents?${query.toString()}`;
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
