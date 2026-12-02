const defaultRetryAfterSeconds = 60;

/** When Jira says a rate-limited credential may read again. */
export class JiraRetryAfter {
  /** `Retry-After` is seconds or an HTTP date; a missing or unreadable one waits a minute. */
  static resetAt(header: string | null): Date {
    const now = Date.now();
    const seconds = Number(header);
    if (header !== null && header.trim() !== '' && Number.isFinite(seconds)) {
      return new Date(now + seconds * 1000);
    }
    const date = header === null ? Number.NaN : Date.parse(header);
    return new Date(
      Number.isNaN(date) ? now + defaultRetryAfterSeconds * 1000 : date,
    );
  }
}
