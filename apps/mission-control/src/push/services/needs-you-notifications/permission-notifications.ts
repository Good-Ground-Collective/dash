import type { NeedsYouOpenedData } from '#src/push/contracts/needs-you-opened-data.ts';

/** A permission ask as a notification reads it. */
export interface PermissionNotificationAsk {
  questionId: string;
  tool: string;
  command: string;
}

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

  /** "<agent> wants to run <tool>". */
  static titleOf(props: {
    agent: string;
    permission: PermissionNotificationAsk;
  }): string {
    return `${props.agent} wants to run ${props.permission.tool}`;
  }
}
