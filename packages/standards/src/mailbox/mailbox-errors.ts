/** Thrown when a mailbox path cannot be worked out from what the caller supplied. */
export class MailboxPathError extends Error {
  override name = 'MailboxPathError';
}
