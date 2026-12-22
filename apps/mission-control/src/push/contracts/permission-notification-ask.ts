/** A permission ask as a notification reads it. */
export interface PermissionNotificationAsk {
  questionId: string;
  tool: string;
  command: string;
  expiresAt: string | null;
}
