const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;

/**
 * How long a merged pull request or a published release stays in the feed after it
 * happened. Home shows the last 24 hours; the second day keeps them through a read that
 * misses them, and they age out after it.
 */
export const recentActivityRetentionMs = 48 * hourMs;

/**
 * How far back a push makes a repository worth reading default branch status and releases
 * for. Repositories pushed to since then are read, and so is any repository the viewer
 * currently has open work in, whenever it was last pushed to. All others are left alone.
 */
export const activeRepositoryWindowMs = 30 * dayMs;
