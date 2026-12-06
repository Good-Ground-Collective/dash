/** Raised when a document cannot be read the way a browser reads it, or reading it would cost more than a document of its size should, so it cannot be shown. */
export class MarkupReadError extends Error {
  override name = 'MarkupReadError';
}
