import { z } from 'zod';
import { BrowserStoredList } from '#lib/browser-storage/browser-stored-list.ts';

export const browserDisclosureStorePropsSchema = z.object({
  key: z.string().min(1),
});

export type BrowserDisclosureStoreProps = z.input<
  typeof browserDisclosureStorePropsSchema
>;

/**
 * Remembers which Home items a person expanded, in this browser. Storage can be missing,
 * full or blocked, and Home must still work, so a failed read means everything is collapsed
 * and a failed write is dropped.
 */
export class BrowserDisclosureStore {
  private readonly list: BrowserStoredList<z.ZodString>;

  constructor(props: BrowserDisclosureStoreProps) {
    const valid = browserDisclosureStorePropsSchema.parse(props);
    this.list = new BrowserStoredList({ key: valid.key, item: z.string() });
  }

  readOpenIds(): string[] {
    return this.list.read();
  }

  writeOpenIds(ids: string[]): void {
    this.list.write(ids);
  }
}
