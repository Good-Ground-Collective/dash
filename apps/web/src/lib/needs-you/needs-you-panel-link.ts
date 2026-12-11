import { z } from 'zod';

/** The query a link adds to show the Needs you panel on arrival, such as one from a push notification. */
export class NeedsYouPanelLink {
  static readonly PARAM = 'needsYou';
  static readonly OPEN = 'open';
  static readonly PERMISSION_PARAM = 'permissionAsk';

  /** The path that opens the Needs you panel on the home page. */
  static href(): string {
    return `/?${NeedsYouPanelLink.PARAM}=${NeedsYouPanelLink.OPEN}`;
  }

  /** Whether the page was opened asking for the Needs you panel. */
  static requested(search: Pick<URLSearchParams, 'get'>): boolean {
    return search.get(NeedsYouPanelLink.PARAM) === NeedsYouPanelLink.OPEN;
  }

  /** The permission ask a push notification names, which the question stack opens at. `null` when the link names none or what it names is not an id. */
  static permissionAsk(search: Pick<URLSearchParams, 'get'>): string | null {
    const value = search.get(NeedsYouPanelLink.PERMISSION_PARAM);
    return z.uuid().safeParse(value).success ? value : null;
  }
}
