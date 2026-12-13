import { z } from 'zod';
import { BrowserStoredList } from '#lib/browser-storage/browser-stored-list.ts';
import { CollapsedInitiativesCookie } from '#lib/objectives/collapse/collapsed-initiatives-cookie.ts';
import { CollapsedInitiatives } from '#lib/objectives/collapse/collapsed-initiatives.ts';

export const collapsedInitiativesStorePropsSchema = z.object({
  viewerId: z.string().min(1).nullish(),
});

export type CollapsedInitiativesStoreProps = z.input<
  typeof collapsedInitiativesStorePropsSchema
>;

/** Remembers, in this browser, which initiatives a viewer folded away. Home and the Objectives page share it, and a blocked or missing storage reads as everything expanded. */
export class CollapsedInitiativesStore {
  private readonly list: BrowserStoredList<z.ZodString>;
  private readonly cookie: CollapsedInitiativesCookie;

  constructor(props: CollapsedInitiativesStoreProps = {}) {
    const { viewerId } = collapsedInitiativesStorePropsSchema.parse(props);
    const viewer = viewerId ?? 'anonymous';
    this.cookie = new CollapsedInitiativesCookie({ viewerId });
    this.list = new BrowserStoredList({
      key: `dash:objectives:collapsed-initiatives:${viewer}`,
      item: z.string(),
    });
  }

  read(): CollapsedInitiatives {
    return new CollapsedInitiatives({ collapsed: this.list.read() });
  }

  write(collapsed: CollapsedInitiatives): void {
    this.list.write(collapsed.ids);
    this.writeCookie(collapsed);
  }

  /** Mirrors the set into a cookie the server reads, so a reload renders it folded before any script runs. A blocked or full cookie jar is dropped like storage. */
  private writeCookie(collapsed: CollapsedInitiatives): void {
    const value = this.cookie.serialize(collapsed);
    if (value === null) return;
    try {
      document.cookie = `${CollapsedInitiativesCookie.NAME}=${encodeURIComponent(value)}; path=/; max-age=${CollapsedInitiativesCookie.MAX_AGE_SECONDS}; samesite=lax`;
    } catch {
      return;
    }
  }
}
