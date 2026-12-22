/** The question is cut to this many characters, ellipsis included. Together with the title limit it keeps a notification readable on a lock screen. */
export const notificationBodyLimit = 140;

/** The agent name in the title is cut to this many characters, ellipsis included. */
export const notificationTitleLimit = 64;

/** How long a push service keeps a notification for a browser that is offline. After an hour the question has usually been answered or has gone stale. */
export const notificationTimeToLiveSeconds = 60 * 60;

/** Apple refuses a notification whose serialized payload is over this many bytes. */
export const apnsPayloadByteLimit = 4096;

/** Apple refuses a collapse id longer than this many bytes. */
export const collapseIdByteLimit = 64;

/** What a notification is for, which the iPhone app uses to pick the buttons it offers: none, one per answer option, or Allow once and Deny. */
export const notificationCategories = [
  'NEEDS_YOU',
  'QUESTION_SINGLE_SELECT',
  'PERMISSION_ASK',
] as const;

export type NotificationCategory = (typeof notificationCategories)[number];
