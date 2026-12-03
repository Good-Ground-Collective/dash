/** Where a review queue row leads. */
export class ReviewQueueLinks {
  /** The Dash pull request view for a feed pull request id such as `acme/api/pull/405`. */
  static pullViewHref(id: string): string {
    return `/github/pulls/${encodeURIComponent(id)}`;
  }
}
