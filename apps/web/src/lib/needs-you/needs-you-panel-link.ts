/** The query a link adds to show the Needs you panel on arrival, such as one from a push notification. */
export class NeedsYouPanelLink {
  static readonly PARAM = 'needsYou';
  static readonly OPEN = 'open';

  /** Whether the page was opened asking for the Needs you panel. */
  static requested(search: Pick<URLSearchParams, 'get'>): boolean {
    return search.get(NeedsYouPanelLink.PARAM) === NeedsYouPanelLink.OPEN;
  }
}
