/** A mention older than this is no longer news, so it is neither kept nor looked for. */
export const maxMentionAgeMilliseconds = 7 * 24 * 60 * 60 * 1000;

/** A read starts this long before the last one ended, so a mention written as that read ran is found by the next. Mentions seen twice are kept once. */
export const mentionReadOverlapMilliseconds = 10 * 60 * 1000;
