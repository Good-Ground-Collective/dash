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
 * item's kind: a question an agent asked, a session that stopped responding, or an objective
 * that needs a decision. A kind this code does not know still gets a plain notification, so a
 * new kind reaches people before anyone teaches this class about it. Clicking any of them
 * opens Dash, where the Needs you bubble lists the item.
 */
export class NeedsYouNotifications {
  /** The notification for the data of a `needs-you.opened` event; data of any shape gives one. */
  static from(props: { data: unknown; webOrigin: string }): PushNotification {
    const item = needsYouOpenedDataSchema.safeParse(props.data).data ?? null;
    const url = `${props.webOrigin}/`;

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
    return { title: 'Dash', body: 'Something needs you', url };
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
