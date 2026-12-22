/** What a notification is for, which the iPhone app uses to pick the buttons it offers: none, one per answer option, or Allow once and Deny. */
export const notificationCategories = [
  'NEEDS_YOU',
  'QUESTION_SINGLE_SELECT',
  'PERMISSION_ASK',
] as const;

export type NotificationCategory = (typeof notificationCategories)[number];
