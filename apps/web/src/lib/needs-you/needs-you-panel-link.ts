/** The query a link adds to show the Needs you panel on arrival, such as one from a push notification. */
export class NeedsYouPanelLink {
  static readonly PARAM = 'needsYou';
  static readonly OPEN = 'open';

  /** The path that opens the Needs you panel on the home page. */
  static href(): string {
    return `/?${NeedsYouPanelLink.PARAM}=${NeedsYouPanelLink.OPEN}`;
  }

  /** Whether the page was opened asking for the Needs you panel. */
  static requested(search: Pick<URLSearchParams, 'get'>): boolean {
    return search.get(NeedsYouPanelLink.PARAM) === NeedsYouPanelLink.OPEN;
  }
}
