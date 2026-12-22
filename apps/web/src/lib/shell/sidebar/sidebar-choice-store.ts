import {
  type SidebarChoice,
  sidebarChoiceCookie,
} from '#lib/shell/sidebar/sidebar-choice-cookie.ts';

/** Remembers the sidebar choice in this browser. */
export interface SidebarChoiceStore {
  write(choice: SidebarChoice): void;
}

export class BrowserSidebarChoiceStore implements SidebarChoiceStore {
  /** A blocked cookie jar is dropped: the choice then lasts as long as the page. */
  write(choice: SidebarChoice): void {
    try {
      const body = `${sidebarChoiceCookie.name}=${choice}; path=/; max-age=${BrowserSidebarChoiceStore.MAX_AGE_SECONDS}; samesite=lax`;
      document.cookie =
        location.protocol === 'https:' ? `${body}; secure` : body;
    } catch {
      return;
    }
  }

  /** Browsers cap cookie lifetimes at 400 days. */
  static readonly MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
}

export const sidebarChoiceStore: SidebarChoiceStore =
  new BrowserSidebarChoiceStore();
