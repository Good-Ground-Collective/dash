import { z } from 'zod';
import { BrowserStoredList } from '#lib/browser-storage/browser-stored-list.ts';

export const browserDisclosureStorePropsSchema = z.object({
  key: z.string().min(1),
});

export type BrowserDisclosureStoreProps = z.input<
  typeof browserDisclosureStorePropsSchema
>;

/**
 * Remembers a list of ids for a key, in this browser. Storage can be missing, full or
 * blocked, and the page must still work, so a failed read returns an empty list and a
 * failed write is dropped. What the ids mean (open or collapsed) is the caller's concern.
 */
export class BrowserDisclosureStore {
  private readonly list: BrowserStoredList<z.ZodString>;

  constructor(props: BrowserDisclosureStoreProps) {
    const valid = browserDisclosureStorePropsSchema.parse(props);
    this.list = new BrowserStoredList({ key: valid.key, item: z.string() });
  }

  readIds(): string[] {
    return this.list.read();
  }

  writeIds(ids: string[]): void {
    this.list.write(ids);
  }
}
