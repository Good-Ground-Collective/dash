import { z } from 'zod';
import { BrowserStoredList } from '#lib/browser-storage/browser-stored-list.ts';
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

  constructor(props: CollapsedInitiativesStoreProps = {}) {
    const viewer =
      collapsedInitiativesStorePropsSchema.parse(props).viewerId ?? 'anonymous';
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
  }
}
