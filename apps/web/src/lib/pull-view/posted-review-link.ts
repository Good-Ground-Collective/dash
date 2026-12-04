/** Where a posted review is on GitHub, when the address is safe to put in a link. */
export class PostedReviewLink {
  /** `url` as given when it is an https address on github.com, otherwise `null`. */
  static href(url: string): string | null {
    if (!URL.canParse(url)) return null;
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') {
      return null;
    }
    return parsed.href;
  }
}
