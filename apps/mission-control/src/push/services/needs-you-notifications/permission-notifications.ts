import type { NeedsYouOpenedData } from '#src/push/contracts/needs-you-opened-data.ts';
import type { PermissionNotificationAsk } from '#src/push/contracts/permission-notification-ask.ts';

/** What a notification says about a permission ask, an agent wanting to run a tool, which the person must answer before it expires and so is announced on its own. */
export class PermissionNotifications {
  /** The permission ask an announcement is about: the newest ask on the item, when it asks permission to run a tool. Null for any other announcement. */
  static askOf(item: NeedsYouOpenedData): PermissionNotificationAsk | null {
    const newest = item.asks?.[0];
    if (!newest?.questionId || !newest.permission) {
      return null;
    }
    return {
      questionId: newest.questionId,
      tool: newest.permission.tool,
      command: newest.permission.command,
    };
  }

  /** Every open permission ask an announcement lists, newest first, so that two asks stored before either was announced are each pushed. Empty unless the newest ask is a permission ask, so an item whose newest question is a plain one keeps its plain push. */
  static asksOf(item: NeedsYouOpenedData): PermissionNotificationAsk[] {
    if (PermissionNotifications.askOf(item) === null) {
      return [];
    }
    const asks: PermissionNotificationAsk[] = [];
    for (const ask of item.asks ?? []) {
      if (ask.questionId && ask.permission) {
        asks.push({
          questionId: ask.questionId,
          tool: ask.permission.tool,
          command: ask.permission.command,
        });
      }
    }
    return asks;
  }

  /** "<agent> wants to run <tool>". */
  static titleOf(props: {
    agent: string;
    permission: PermissionNotificationAsk;
  }): string {
    return `${props.agent} wants to run ${props.permission.tool}`;
  }
}
