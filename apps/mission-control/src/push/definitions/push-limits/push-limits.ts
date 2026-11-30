/** The question is cut to this many characters, ellipsis included, so a notification stays readable on a lock screen and far inside a push message's 4 KB limit. */
export const notificationBodyLimit = 140;

/** How long a push service keeps a notification for a browser that is offline. After an hour the question has usually been answered or has gone stale. */
export const notificationTimeToLiveSeconds = 60 * 60;
